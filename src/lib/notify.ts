import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "./db";
import { randomId } from "./id";
import { activity, boards, notifications } from "./schema";

type Board = typeof boards.$inferSelect;

/** Records something that happened on a board (shown in its Activity panel). */
export async function logActivity(boardId: string, actor: { id?: string; name: string }, kind: string, text: string) {
  await db()
    .insert(activity)
    .values({ id: randomId(14), boardId, actorId: actor.id ?? null, actor: actor.name.slice(0, 80), kind, text: text.slice(0, 500) })
    .catch(() => {});
}

/** "X edited the board" at most once per person per board every 30 minutes. */
export async function logEdit(board: Board, actor: { id: string; name: string }, origin?: string) {
  const since = new Date(Date.now() - 30 * 60_000);
  const [recent] = await db()
    .select({ id: activity.id })
    .from(activity)
    .where(and(eq(activity.boardId, board.id), eq(activity.actorId, actor.id), eq(activity.kind, "edit"), gt(activity.createdAt, since)))
    .limit(1);
  if (recent) return;
  await logActivity(board.id, actor, "edit", "edited the board");
  await postWebhook(board, `✏️ ${actor.name} is editing “${board.name}”`, origin);
}

export async function boardActivity(boardId: string, limit = 100) {
  return db().select().from(activity).where(eq(activity.boardId, boardId)).orderBy(desc(activity.createdAt)).limit(limit);
}

/** Adds in-app notifications and (when email is set up) sends an email to each person. */
export async function notifyPeople(emails: string[], n: { boardId: string; kind: string; actor: string; text: string; subject: string; url: string }) {
  const unique = [...new Set(emails.map((e) => e.toLowerCase()))].filter(Boolean);
  if (!unique.length) return 0;
  await db()
    .insert(notifications)
    .values(unique.map((email) => ({ id: randomId(14), email, boardId: n.boardId, kind: n.kind, actor: n.actor.slice(0, 80), text: n.text.slice(0, 500) })))
    .catch(() => {});
  for (const to of unique) await sendEmail(to, n.subject, `${n.text}\n\nOpen the board: ${n.url}\n\nYou're getting this because you were mentioned or invited on Tackboard.`);
  return unique.length;
}

export async function sendEmail(to: string, subject: string, text: string) {
  if (!process.env.AUTH_RESEND_KEY) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.AUTH_RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM || "Tackboard <onboarding@resend.dev>", to, subject, text }),
  }).catch(() => null);
  return !!res?.ok;
}

/** Only these hosts are accepted as webhook addresses (Slack and Microsoft Teams / Power Automate). */
export function webhookAllowed(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(hooks\.slack\.com|webhook\.office\.com|office\.com|logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Posts a short message to the board's Slack or Teams channel, if one is connected. */
export async function postWebhook(board: Board, text: string, origin?: string) {
  const url = board.webhook;
  if (!url || !webhookAllowed(url)) return;
  const link = origin ? `${origin}/b/${board.id}` : "";
  const slack = /hooks\.slack\.com/.test(url);
  const body = slack
    ? { text: link ? `${text} — <${link}|open board>` : text }
    : {
        // Teams workflows expect an Adaptive Card; classic connectors accept "text" too
        type: "message",
        text: link ? `${text} — [open board](${link})` : text,
        attachments: [
          {
            contentType: "application/vnd.microsoft.card.adaptive",
            content: {
              type: "AdaptiveCard",
              version: "1.4",
              body: [{ type: "TextBlock", text, wrap: true }],
              ...(link ? { actions: [{ type: "Action.OpenUrl", title: "Open board", url: link }] } : {}),
            },
          },
        ],
      };
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }).catch(() => {});
}
