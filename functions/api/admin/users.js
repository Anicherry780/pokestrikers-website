import { json, err, purgeUser, DAY_MS, MAX_ACCOUNTS_PER_IP, REG_WINDOW_DAYS } from "../_utils.js";
import { requireAdmin } from "./_admin.js";

// GET /api/admin/users — list all users with their code-claim activity.
export async function onRequestGet({ request, env }) {
  if (!(await requireAdmin(request, env))) return err("Admin access required.", 403);

  const base = `u.id, u.username, u.is_admin, u.created_at,
                u.daily_codes_used, u.bonus_unlocked_today, u.last_reset_date,
                (SELECT COUNT(*) FROM codes WHERE uploaded_by = u.id) AS uploaded,
                (SELECT COUNT(*) FROM codes WHERE claimed_by  = u.id) AS claimed`;

  // is_banned and ip_address arrive via a migration. Until it has been run the
  // panel still lists everyone, just without the ban state and IP column, rather
  // than erroring out entirely.
  let results, migrated = true;
  try {
    ({ results } = await env.DB.prepare(
      `SELECT ${base}, COALESCE(u.is_banned, 0) AS is_banned,
              COALESCE(u.ip_address, '') AS ip_address
         FROM users u ORDER BY u.id DESC`
    ).all());
  } catch {
    migrated = false;
    ({ results } = await env.DB.prepare(
      `SELECT ${base} FROM users u ORDER BY u.id DESC`
    ).all());
    results = (results || []).map((u) => ({ ...u, is_banned: 0, ip_address: "" }));
  }

  // The stored counters only reset when that user next logs in or claims, so a
  // user whose 24h window has already ended would otherwise show "used 1" forever.
  const now = Date.now();
  const users = (results || []).map((u) => {
    const started = u.last_reset_date ? new Date(u.last_reset_date).getTime() : NaN;
    const expired = !isNaN(started) && now - started >= DAY_MS;
    return expired ? { ...u, daily_codes_used: 0, bonus_unlocked_today: 0 } : u;
  });

  return json({ users, migrated, ip_limit: MAX_ACCOUNTS_PER_IP, ip_window_days: REG_WINDOW_DAYS });
}

// DELETE /api/admin/users — erase a user on their behalf. Body: { id }
// This is how a "please delete my data" email gets actioned for someone who
// can't log in themselves.
export async function onRequestDelete({ request, env }) {
  if (!(await requireAdmin(request, env))) return err("Admin access required.", 403);

  let body;
  try { body = await request.json(); } catch { return err("Invalid request body"); }

  const id = parseInt(body.id, 10);
  if (!id) return err("Which account should be removed?");

  const target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  if (!target) return err("No such account.", 404);
  if (target.is_admin) return err("The admin account can't be deleted.", 403);

  await purgeUser(env, target);

  return json({ deleted: true, username: target.username });
}
