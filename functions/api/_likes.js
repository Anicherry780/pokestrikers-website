// Likes on chat messages. The table is created the first time someone likes a
// message, so there is no migration to run by hand.
export async function withLikes(env, fn) {
  try { return await fn(); }
  catch (e) {
    if (!/no such table/i.test(String(e && e.message))) throw e;
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS message_likes (
         message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL,
         PRIMARY KEY (message_id, user_id))`
    ).run();
    return fn();
  }
}

export const countLikes = (env, id) => withLikes(env, async () => {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM message_likes WHERE message_id = ?").bind(id).first();
  return row.n;
});
