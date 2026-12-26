import { json, err, getUser, nowIso } from "../_utils.js";
import { withLikes, countLikes } from "../_likes.js";
import { requireAdmin } from "../admin/_admin.js";

// DELETE /api/chat/:id — moderation. Admin only.
export async function onRequestDelete({ request, env, params }) {
  if (!(await requireAdmin(request, env))) return err("Admin access required.", 403);

  const id = parseInt(params.id, 10);
  if (!id) return err("Invalid message id.");

  const res = await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(id).run();
  if (!res.meta.changes) return err("Message not found.", 404);
  await withLikes(env, () => env.DB.prepare("DELETE FROM message_likes WHERE message_id = ?").bind(id).run());

  return json({ success: true, deleted: id });
}

// POST /api/chat/:id — logged-in only. Like or unlike a message. Body: { like: true|false }
export async function onRequestPost({ request, env, params }) {
  const user = await getUser(request, env);
  if (!user) return err("Log in to like messages.", 401);

  const id = parseInt(params.id, 10);
  if (!id) return err("Invalid message id.");
  let b;
  try { b = await request.json(); } catch { return err("Invalid request body"); }

  if (!(await env.DB.prepare("SELECT id FROM messages WHERE id = ?").bind(id).first()))
    return err("Message not found.", 404);

  await withLikes(env, () => (b.like
    ? env.DB.prepare("INSERT OR IGNORE INTO message_likes (message_id, user_id, created_at) VALUES (?, ?, ?)").bind(id, user.id, nowIso())
    : env.DB.prepare("DELETE FROM message_likes WHERE message_id = ? AND user_id = ?").bind(id, user.id)
  ).run());
  return json({ id, liked: !!b.like, likes: await countLikes(env, id) });
}
