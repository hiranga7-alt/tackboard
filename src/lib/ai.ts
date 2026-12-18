/**
 * The board assistant: sends the user's request (plus a compact view of the board)
 * to Claude or ChatGPT and gets back a structured "board plan".
 * The plan describes WHAT to create (nodes, links, groups); the app lays it out.
 * Shared by the web app (/api/ai) and the desktop app.
 */
import { SHAPES } from "@/board/types";

export type Provider = "claude" | "openai";
export type AiTurn = { role: "user" | "assistant"; text: string };
export type AiRequest = { prompt: string; history?: AiTurn[]; board?: unknown };
export type AiConfig = { provider: Provider; key: string; model?: string };

export const PROVIDER_NAMES: Record<Provider, string> = { claude: "Claude", openai: "ChatGPT" };
export const DEFAULT_MODELS: Record<Provider, string> = { claude: "claude-sonnet-5-5", openai: "gpt-5" };

export class AiError extends Error {
  constructor(
    msg: string,
    public status = 502,
  ) {
    super(msg);
  }
}

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string", description: "One or two friendly sentences telling the user what you made or changed." },
    layout: {
      type: "string",
      enum: ["flow", "mindmap", "columns", "grid", "none"],
      description:
        "How new nodes are arranged. flow = process/flowchart/architecture/network with edges; mindmap = one root and parent links; columns = groups side by side (kanban, retro, categories, SWOT); grid = loose ideas/brainstorm; none = only updating or deleting existing items.",
    },
    direction: { type: "string", enum: ["right", "down"], description: "flow only: which way the flow runs. Default right." },
    title: { type: "string", description: "Optional short title; becomes a frame around the new content." },
    groups: {
      type: "array",
      description: "columns only: the columns, in order.",
      items: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, color: { type: "string" } }, required: ["id", "title"] },
    },
    nodes: {
      type: "array",
      description: "New items to add. Keep text short: a few words, at most ~15 words for stickies.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Your own short id, unique in this plan, e.g. n1." },
          type: { type: "string", enum: ["sticky", "shape", "text", "mind", "icon"] },
          icon: { type: "string", description: "icon nodes: a Lucide icon name, e.g. router, server, cloud, database, wifi, shield, brick-wall-fire, laptop, monitor, smartphone, printer, hard-drive, network, globe, lock, user, users, building-2, mail, cpu, container. text becomes its label." },
          shape: { type: "string", enum: SHAPES, description: "shape nodes: ellipse for start/end, diamond for decisions, round for steps, cylinder for databases/storage, hexagon for services/devices, parallelogram for input/output." },
          text: { type: "string" },
          color: { type: "string", description: "A name (yellow, orange, pink, purple, blue, green, mint, peach, red, teal, gray, white, light yellow, light blue, dark blue, dark green, navy, violet, magenta, amber, black) or #rrggbb." },
          group: { type: "string", description: "columns only: id of the group this node belongs to." },
          parent: { type: "string", description: "mindmap only: id of the parent node. The root has no parent." },
        },
        required: ["id", "type", "text"],
      },
    },
    edges: {
      type: "array",
      description: "Connections. from/to are node ids from this plan, or ids of existing board items.",
      items: {
        type: "object",
        properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string", description: "Short label such as Yes / No / HTTPS." }, style: { type: "string", enum: ["arrow", "line", "dashed"] } },
        required: ["from", "to"],
      },
    },
    update: {
      type: "array",
      description: "Changes to EXISTING board items, using ids from the board context. Only when the user asks to change, rewrite, recolor or fix existing content.",
      items: { type: "object", properties: { id: { type: "string" }, text: { type: "string" }, color: { type: "string" } }, required: ["id"] },
    },
    delete: { type: "array", description: "Ids of EXISTING board items to remove. Only when the user clearly asks.", items: { type: "string" } },
  },
  required: ["reply", "layout", "nodes"],
} as const;

const SYSTEM = `You are the assistant inside Tackboard, an online whiteboard (like Miro). The user describes what they want on the board and you answer by calling build_board with a plan.

How to plan:
- Pick the layout that fits: flowcharts, processes, user flows, architectures and network diagrams -> "flow" with edges; mind maps and topic breakdowns -> "mindmap" (exactly one root, every other node has a parent); kanban, retros, categorised lists, SWOT, pros/cons -> "columns" with groups; brainstorms and idea lists -> "grid".
- Stickies for ideas and notes; shapes for diagram boxes; mind nodes for mind maps; text only for headings or longer notes.
- For network, infrastructure and architecture diagrams prefer "icon" nodes (router, server, brick-wall-fire for firewalls, wifi, laptop, monitor, printer, database, cloud, globe for the internet…) with a short label as text.
- Keep each node's text short and concrete. Use the user's language.
- Typical size: 5–30 nodes. Do not exceed 120.
- Use colour to carry meaning (e.g. green = good, pink = problems, yellow = ideas, blue = steps). Use colour names.
- Label decision branches (Yes / No). Use "dashed" edges for optional or async paths.
- You receive the current board (or the user's selection) as JSON. When the user refers to "this", "these", "the selection" or existing content, work from it: summarise it, cluster it, turn it into a diagram, extend it, or fix it.
- Use "update"/"delete" only for existing ids from the board context, and only when the user asks to change or remove things. Never invent ids for update/delete.
- If the request is unclear, make a sensible first version and say in the reply what you assumed.`;

function userMessage(req: AiRequest) {
  const board = req.board ? `\n\nCurrent board context (JSON):\n${JSON.stringify(req.board).slice(0, 60_000)}` : "";
  return `${req.prompt.slice(0, 8000)}${board}`;
}

async function readError(res: Response, who: string) {
  let msg = "";
  try {
    const j = await res.json();
    msg = j?.error?.message || j?.message || "";
  } catch {}
  if (res.status === 401 || res.status === 403) return new AiError(`${who} rejected the API key. Check it in settings.`, 401);
  if (res.status === 429) return new AiError(`${who} says you're over your rate limit or out of credit. ${msg}`.trim(), 429);
  if (res.status === 404) return new AiError(`${who} doesn't know that model. ${msg}`.trim(), 400);
  return new AiError(`${who} returned an error (${res.status}). ${msg}`.trim(), 502);
}

export async function runAgent(cfg: AiConfig, req: AiRequest): Promise<unknown> {
  if (!req.prompt?.trim()) throw new AiError("Write what you'd like on the board.", 400);
  const history = (req.history ?? []).slice(-8).map((t) => ({ role: t.role, content: String(t.text).slice(0, 4000) }));
  const model = cfg.model || DEFAULT_MODELS[cfg.provider];

  if (cfg.provider === "claude") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": cfg.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        system: SYSTEM,
        tools: [{ name: "build_board", description: "Add, change or remove items on the whiteboard.", input_schema: PLAN_SCHEMA }],
        tool_choice: { type: "tool", name: "build_board" },
        messages: [...history, { role: "user", content: userMessage(req) }],
      }),
    }).catch(() => {
      throw new AiError("Couldn't reach Claude. Check the internet connection.");
    });
    if (!res.ok) throw await readError(res, "Claude");
    const j = (await res.json()) as { content?: { type: string; input?: unknown }[]; stop_reason?: string };
    const tool = j.content?.find((c) => c.type === "tool_use");
    if (!tool?.input) throw new AiError(j.stop_reason === "max_tokens" ? "The answer was too long. Ask for something smaller." : "Claude didn't return a board plan. Try rephrasing.");
    return tool.input;
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      max_completion_tokens: 16000,
      response_format: { type: "json_schema", json_schema: { name: "build_board", schema: PLAN_SCHEMA, strict: false } },
      messages: [{ role: "system", content: SYSTEM + "\n\nRespond with the plan as JSON matching the schema." }, ...history, { role: "user", content: userMessage(req) }],
    }),
  }).catch(() => {
    throw new AiError("Couldn't reach OpenAI. Check the internet connection.");
  });
  if (!res.ok) throw await readError(res, "OpenAI");
  const j = (await res.json()) as { choices?: { message?: { content?: string; refusal?: string }; finish_reason?: string }[] };
  const ch = j.choices?.[0];
  if (ch?.message?.refusal) throw new AiError(ch.message.refusal, 400);
  try {
    return JSON.parse(ch?.message?.content || "");
  } catch {
    throw new AiError(ch?.finish_reason === "length" ? "The answer was too long. Ask for something smaller." : "ChatGPT didn't return a board plan. Try rephrasing.");
  }
}
