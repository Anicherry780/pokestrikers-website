import { json, err, getUser, nowIso } from "./_utils.js";
import { withLikes } from "./_likes.js";

const PAGE_SIZE = 50;
const MAX_LENGTH = 300;
const COOLDOWN_MS = 3000;   // per-user gap between messages

// Unanchored twin of CODE_REGEX: the dashed form is always a code.
const CODE_ANYWHERE = /[A-Z0-9]{3}-[A-Z0-9]{4}-[A-Z0-9]{3}-[A-Z0-9]{3}/;
// The same groups split by spaces, dots and so on. Ordinary words fit this shape
// too ("use. What set are"), so the groups must also look like a code.
const CODE_SPACED = /(?<![A-Z0-9])(?=([A-Z0-9]{3})[\s._|-]+([A-Z0-9]{4})[\s._|-]+([A-Z0-9]{3})[\s._|-]+([A-Z0-9]{3})(?![A-Z0-9]))/g;

export function looksLikeCode(text) {
  const upper = String(text).toUpperCase();
  if (CODE_ANYWHERE.test(upper.replace(/\s*-\s*/g, "-"))) return true;
  for (const [, ...groups] of upper.matchAll(CODE_SPACED)) {
    const withDigit = groups.filter((g) => /\d/.test(g));
    // "the 2026 set was" has one plain number; a code mixes letters and digits.
    if (withDigit.length > 1 || withDigit.some((g) => /[A-Z]/.test(g))) return true;
  }
  return false;
}

// codes_shared follows the leaderboard's privacy switch: hidden trainers show nothing.
const SELECT = `
  SELECT m.id, m.username, m.body, m.created_at, COALESCE(u.is_admin, 0) AS is_admin,
         CASE WHEN COALESCE(u.hide_from_leaderboard, 0) = 0 THEN COALESCE(u.donated_count, 0) ELSE 0 END AS codes_shared,
         (SELECT COUNT(*) FROM message_likes l WHERE l.message_id = m.id) AS likes,
         EXISTS (SELECT 1 FROM message_likes l WHERE l.message_id = m.id AND l.user_id = ?1) AS liked
    FROM messages m
    LEFT JOIN users u ON u.username = m.username COLLATE NOCASE`;

// GET /api/chat — public. Newest PAGE_SIZE messages, oldest first.
//   ?since=<id>   only messages after that id, so the client can poll cheaply
//   ?before=<id>  the page of messages older than that id
//   ?q=<text>     messages whose text or author contains it
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const num = (k) => parseInt(url.searchParams.get(k) || "0", 10) || 0;
  const since = num("since"), before = num("before");
  const q = (url.searchParams.get("q") || "").trim().replace(/^@/, "").slice(0, 60).toLowerCase();

  const viewer = await getUser(request, env).catch(() => null);
  const uid = viewer ? viewer.id : 0;

  const { results } = await withLikes(env, () => (since
    ? env.DB.prepare(`${SELECT} WHERE m.id > ?2 ORDER BY m.id ASC LIMIT ?3`).bind(uid, since, PAGE_SIZE)
    : env.DB.prepare(
        `SELECT * FROM (${SELECT}
          WHERE (?2 = 0 OR m.id < ?2)
            AND (?3 = '' OR instr(lower(m.body), ?3) > 0 OR instr(lower(m.username), ?3) > 0)
          ORDER BY m.id DESC LIMIT ?4) ORDER BY id ASC`
      ).bind(uid, before, q, PAGE_SIZE)
  ).all());

  return json({ messages: results || [], page_size: PAGE_SIZE });
}

// POST /api/chat — logged-in only. Body: { body: "..." }
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err("Log in to join the chat.", 401);

  let payload;
  try { payload = await request.json(); } catch { return err("Invalid request body"); }

  const body = String(payload.body || "").replace(/\s+/g, " ").trim();
  if (!body) return err("Type a message first.");
  if (body.length > MAX_LENGTH) return err(`Keep it under ${MAX_LENGTH} characters.`);

  // Codes belong in the vault, not the chat: posting one here would bypass the
  // claim limit, the cooldown and the used_codes ledger entirely.
  if (looksLikeCode(body))
    return err("Please don't post codes in chat. Upload them to the vault so they're shared fairly.", 422);

  const last = await env.DB.prepare(
    "SELECT created_at FROM messages WHERE username = ? ORDER BY id DESC LIMIT 1"
  ).bind(user.username).first();

  if (last) {
    const gap = Date.now() - new Date(last.created_at).getTime();
    if (gap >= 0 && gap < COOLDOWN_MS) return err("Slow down a second.", 429);
  }

  const created = nowIso();
  const res = await env.DB.prepare(
    "INSERT INTO messages (username, body, created_at) VALUES (?, ?, ?)"
  ).bind(user.username, body, created).run();

  return json({
    message: {
      id: res.meta.last_row_id,
      username: user.username,
      body,
      created_at: created,
      is_admin: user.is_admin ? 1 : 0,
    },
  }, 201);
}
