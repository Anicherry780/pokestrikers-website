import { json, err, getUser } from "./_utils.js";

// GET /api/leaderboard — public. Top contributors by number of codes donated.
// Usernames and counts only. Accounts that opted out, are banned, or are the
// admin never appear.
export async function onRequestGet({ request, env }) {
  const viewer = await getUser(request, env).catch(() => null);

  let rows = [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT username, donated_count AS donated
         FROM users
        WHERE COALESCE(donated_count, 0) > 0
          AND COALESCE(hide_from_leaderboard, 0) = 0
          AND COALESCE(is_banned, 0) = 0
          AND is_admin = 0
        ORDER BY donated_count DESC, username COLLATE NOCASE ASC
        LIMIT 25`
    ).all();
    rows = results || [];
  } catch { /* phase 2 migration not applied yet */ }

  return json({
    leaders: rows.map((r, i) => ({ rank: i + 1, username: r.username, donated: r.donated })),
    me: viewer ? {
      username: viewer.username,
      donated: Number(viewer.donated_count) || 0,
      hidden: !!viewer.hide_from_leaderboard,
      admin: !!viewer.is_admin,
    } : null,
  }, 200, { "Cache-Control": viewer ? "no-store" : "public, max-age=60", "Vary": "Authorization" });
}

// POST /api/leaderboard — a logged-in user hides or shows themselves. Body: { hidden: true|false }
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err("Not authenticated.", 401);

  let body;
  try { body = await request.json(); } catch { return err("Invalid request body"); }
  const hidden = body.hidden ? 1 : 0;

  try {
    await env.DB.prepare("UPDATE users SET hide_from_leaderboard = ? WHERE id = ?").bind(hidden, user.id).run();
  } catch {
    return err("The leaderboard isn't set up yet. Please try again later.", 503);
  }
  return json({ hidden: !!hidden });
}
