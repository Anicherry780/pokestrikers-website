// Public multi-use codes (the ones Pokemon posts for everyone).
// They live in their own table, so nothing here can touch the community vault.
//
// status: waiting = found on the official account with an end date, needs approval
//         nodate  = found, but no end date was stated (listed quietly, no alert)
//         live    = approved by the admin and shown to visitors until ends_at
//         dismissed / ended = kept only so the same code never comes back
import { nowIso } from "./api/_utils.js";

export const FOUND_FILE = "/data/found-codes.json";
export const STALE_DAYS = 8;     // the checker runs twice a week

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const FIRST = [
  ["DELTAREIGN26", "4 Mega Evolution: Delta Reign booster packs", "2027-02-04T17:00:00.000Z", "2026-11-06T20:00:01.229Z"],
  ["AMONGTHESTARS", "Rayquaza Among the Stars card sleeves, 1,000 Trainer Points and 1,000 Trade Credits", "2027-02-04T17:00:00.000Z", "2026-11-25T17:00:01.028Z"],
];

// Creates the table the first time it is needed, with the two codes that were
// already on the page.
async function createTable(env) {
  const at = "2026-12-26T17:30:00.000Z";
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS public_codes (
      code TEXT PRIMARY KEY, reward TEXT NOT NULL DEFAULT '', ends_at TEXT,
      status TEXT NOT NULL, posted_at TEXT, post_url TEXT, image_url TEXT,
      created_at TEXT NOT NULL, approved_at TEXT, date_guess INTEGER NOT NULL DEFAULT 0)`),
    ...FIRST.map(([code, reward, ends, posted]) => env.DB.prepare(
      `INSERT OR IGNORE INTO public_codes (code, reward, ends_at, status, posted_at, created_at, approved_at)
       VALUES (?, ?, ?, 'live', ?, ?, ?)`).bind(code, reward, ends, posted, at, at)),
  ]);
}
// date_guess = 1 means the end date is the admin's own guess: visitors see "End
// date not announced", and the date only decides when the code comes off.
// The first version of the table did not have it.
async function addDateGuess(env) {
  try { await env.DB.prepare("ALTER TABLE public_codes ADD COLUMN date_guess INTEGER NOT NULL DEFAULT 0").run(); }
  catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  await env.DB.prepare("UPDATE public_codes SET date_guess = 1 WHERE code = 'MAL03CC7PM5H8T'").run();
}
export async function withTable(env, fn) {
  try { return await fn(); }
  catch (e) {
    const msg = String(e && e.message);
    if (/no such table/i.test(msg)) await createTable(env);
    else if (/no such column|no column named/i.test(msg)) await addDateGuess(env);
    else throw e;
    return fn();
  }
}

export async function livePublicCodes(env) {
  const { results } = await withTable(env, () => env.DB.prepare(
    `SELECT code, reward, ends_at, approved_at, date_guess FROM public_codes
      WHERE status = 'live' AND ends_at > ? ORDER BY posted_at DESC, approved_at DESC`
  ).bind(nowIso()).all());
  return results || [];
}

// Bring in what the checker found and tell the admin about new dated codes.
export async function syncFound(env, request, admin) {
  let file = null;
  try {
    const r = await env.ASSETS.fetch(new URL(FOUND_FILE, request.url));
    if (r.ok) file = await r.json();
  } catch { /* the file is optional */ }

  const link = (u, host) => (String(u || "").startsWith(`https://${host}/`) ? String(u) : null);
  const now = nowIso();
  await withTable(env, () => env.DB.prepare(
    `UPDATE public_codes SET status = 'ended'
      WHERE status IN ('live', 'waiting') AND ends_at IS NOT NULL AND ends_at <= ?`
  ).bind(now).run());

  for (const c of (file && Array.isArray(file.codes) ? file.codes : []).slice(0, 30)) {
    if (!/^[A-Z0-9]{5,30}$/.test(String(c.code || ""))) continue;
    const ends = c.ends_at && !isNaN(Date.parse(c.ends_at)) ? new Date(c.ends_at).toISOString() : null;
    if (ends && ends <= now) continue;
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO public_codes (code, reward, ends_at, status, posted_at, post_url, image_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(c.code, String(c.reward || "").slice(0, 160), ends, ends ? "waiting" : "nodate",
      c.posted_at || null, link(c.post_url, "bsky.app"), link(c.image_url, "cdn.bsky.app"), now).run();
    if (res.meta.changes && ends) {
      await env.DB.prepare(
        "INSERT INTO notifications (username, message, pack_name, is_read, created_at) VALUES (?, ?, ?, 0, ?)"
      ).bind(admin.username, `New official code found: ${c.code}. Test it, then approve it in the Admin panel.`, "Public codes", now).run();
    }
  }

  const news = (file && Array.isArray(file.news) ? file.news : []).slice(0, 10).map((n) => ({
    note: String(n.note || "").slice(0, 400),
    day: /^\d{4}-\d\d-\d\d$/.test(String(n.day)) ? n.day : null,
    posted_at: n.posted_at || null,
    post_url: link(n.post_url, "bsky.app") || link(n.post_url, "community.pokemon.com"),
    image_url: link(n.image_url, "cdn.bsky.app"),
  })).filter((n) => n.note);

  // On the day Pokemon named for a new code, ring the bell once.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  if (news.some((n) => n.day === today)) {
    await env.DB.prepare(
      `INSERT INTO notifications (username, message, pack_name, is_read, created_at)
         SELECT ?1, ?2, 'Public codes', 0, ?3
          WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE username = ?1 AND message = ?2)`
    ).bind(admin.username, `Pok\u00e9mon said a new code comes out today (${today}). Check the Public codes tab.`, now).run();
  }
  return { checked: file ? file.last_checked || null : null, news };
}

const day = (iso) => new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Los_Angeles", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

const rowsHtml = (codes) => codes.map((c) =>
  `<tr${c.date_guess ? "" : ` data-ends="${esc(c.ends_at)}"`}><td><b class="pub-code">${esc(c.code)}</b>` +
  `<button type="button" class="btn small ghost" data-copy="${esc(c.code)}">Copy</button></td>` +
  `<td class="pub-reward">${esc(c.reward)}<span class="muted">${c.date_guess ? "End date not announced" : `Ends ${esc(day(c.ends_at))}`}</span></td></tr>`).join("");

// Rewrites the codes table in a page. If the database cannot be read, the rows
// written in the page itself stay, minus any whose end time has passed.
export async function fillPublic(response, env) {
  let codes = null;
  try { codes = await livePublicCodes(env); } catch { /* keep the page's own rows */ }
  const now = Date.now();
  let rw = new HTMLRewriter();
  if (codes) {
    rw = rw
      .on("#public-codes", { element(el) {
        el.setInnerContent(rowsHtml(codes) ||
          `<tr><td colspan="2" class="muted">No public codes right now. Check back soon.</td></tr>`, { html: true });
      } })
      .on("#public-card", { element(el) { if (codes.length) el.removeAttribute("hidden"); } });
    const last = codes.map((c) => c.approved_at).filter(Boolean).sort().pop();
    if (last) {
      const text = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", day: "numeric", month: "long", year: "numeric" }).format(new Date(last));
      rw = rw.on("#pub-updated", { element(el) { el.setAttribute("datetime", last.slice(0, 10)); el.setInnerContent(text); } });
    }
  } else {
    rw = rw.on("tr[data-ends]", { element(el) {
      if (Date.parse(el.getAttribute("data-ends")) <= now) el.remove();
    } });
  }
  return rw.transform(response);
}
