import { json, err, nowIso } from "../_utils.js";
import { requireAdmin } from "./_admin.js";
import { syncFound, withTable, STALE_DAYS } from "../../_public.js";

// GET /api/admin/public-codes - what is waiting, undated and live.
export async function onRequestGet({ request, env }) {
  const admin = await requireAdmin(request, env);
  if (!admin) return err("Admin access required.", 403);

  const { checked, news } = await syncFound(env, request, admin);
  const { results } = await withTable(env, () => env.DB.prepare(
    `SELECT code, reward, ends_at, status, posted_at, post_url, image_url, date_guess FROM public_codes
      WHERE status IN ('waiting', 'nodate', 'live') ORDER BY posted_at DESC`
  ).all());
  return json({
    codes: results || [],
    news,
    last_checked: checked,
    stale: !checked || Date.now() - Date.parse(checked) > STALE_DAYS * 86400000,
  });
}

// POST /api/admin/public-codes
//   { action: "approve", code, reward, ends_at, date_guess }  show it (also adds or edits by hand)
//   { action: "remove", code }                    take it off / ignore it
export async function onRequestPost({ request, env }) {
  if (!(await requireAdmin(request, env))) return err("Admin access required.", 403);

  let b;
  try { b = await request.json(); } catch { return err("Invalid request body"); }
  const code = String(b.code || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{5,30}$/.test(code)) {
    return err("Type the code with letters and numbers only. One-time codes with dashes belong in Scan / Add.");
  }

  if (b.action === "remove") {
    const r = await withTable(env, () => env.DB.prepare(
      "UPDATE public_codes SET status = 'dismissed' WHERE code = ?").bind(code).run());
    return r.meta.changes ? json({ code, removed: true }) : err("That code isn't in the list.", 404);
  }
  if (b.action !== "approve") return err("Unknown action.");

  const reward = String(b.reward || "").replace(/\s+/g, " ").trim();
  if (!reward || reward.length > 160) return err("Write what the code gives (up to 160 characters).");
  const end = Date.parse(b.ends_at || "");
  if (isNaN(end)) return err("An end date is required before a code can go live.");
  if (end <= Date.now()) return err("That end date has already passed.");
  if (end > Date.now() + 730 * 86400000) return err("That end date is more than 2 years away. Please check it.");

  const now = nowIso();
  await withTable(env, () => env.DB.prepare(
    `INSERT INTO public_codes (code, reward, ends_at, status, posted_at, created_at, approved_at, date_guess)
       VALUES (?1, ?2, ?3, 'live', ?4, ?4, ?4, ?5)
     ON CONFLICT(code) DO UPDATE SET reward = ?2, ends_at = ?3, status = 'live', approved_at = ?4, date_guess = ?5`
  ).bind(code, reward, new Date(end).toISOString(), now, b.date_guess ? 1 : 0).run());
  return json({ code, live: true });
}
