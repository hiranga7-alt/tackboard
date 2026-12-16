import { currentUser } from "@/auth";
import { canEdit, getAccess } from "@/lib/access";
import { AiError, runAgent, type Provider } from "@/lib/ai";

export const maxDuration = 120;

const KEYS: Record<Provider, string | undefined> = { claude: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY };
const MODELS: Record<Provider, string | undefined> = { claude: process.env.ANTHROPIC_MODEL, openai: process.env.OPENAI_MODEL };
const providers = () => (Object.keys(KEYS) as Provider[]).filter((p) => KEYS[p]);

// Simple per-user limit so one person can't run up the bill (per server instance).
const LIMIT = Number(process.env.AI_REQUESTS_PER_HOUR) || 60;
const usage = new Map<string, number[]>();
function allow(userId: string) {
  const now = Date.now(),
    hour = 3_600_000;
  const recent = (usage.get(userId) ?? []).filter((t) => now - t < hour);
  if (recent.length >= LIMIT) return false;
  recent.push(now);
  usage.set(userId, recent);
  return true;
}

/** Which AI providers this deployment has keys for. */
export async function GET() {
  return Response.json({ providers: providers(), canConfigure: false });
}

/** Runs the board assistant for someone who can edit the board. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { boardId?: string; provider?: Provider; prompt?: string; history?: []; board?: unknown };
  const { role } = await getAccess(body.boardId || "", user);
  if (!canEdit(role)) return new Response("You can't edit this board", { status: 403 });
  const provider = body.provider && KEYS[body.provider] ? body.provider : providers()[0];
  if (!provider) return new Response("No AI provider is set up. Add ANTHROPIC_API_KEY or OPENAI_API_KEY in Vercel.", { status: 501 });
  if (!allow(user.id)) return new Response(`You've reached the limit of ${LIMIT} AI requests an hour. Try again later.`, { status: 429 });
  try {
    const plan = await runAgent({ provider, key: KEYS[provider]!, model: MODELS[provider] }, { prompt: String(body.prompt || ""), history: body.history, board: body.board });
    return Response.json(plan);
  } catch (e) {
    if (e instanceof AiError) return new Response(e.message, { status: e.status });
    return new Response("The AI request failed. Try again.", { status: 502 });
  }
}
