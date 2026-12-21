import { currentUser } from "@/auth";
import { getAccess } from "@/lib/access";
import { boardActivity } from "@/lib/notify";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const { role } = await getAccess(id, user);
  if (!role) return new Response("No access", { status: 403 });
  const rows = await boardActivity(id);
  return Response.json(rows.map((r) => ({ id: r.id, actor: r.actor, kind: r.kind, text: r.text, at: r.createdAt.getTime() })));
}
