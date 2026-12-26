// Pure text helpers for the public code checker (no network, easy to test).

const MONTHS = ["january", "february", "march", "april", "may", "june", "july",
  "august", "september", "october", "november", "december"];
const MONTH_RE = `(${MONTHS.join("|")})`;

// Codes are written in capitals inside quotes or brackets, or after "Code:".
export function findCodes(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/["“”『「]\s*([A-Z0-9]{6,30})\s*["“”』」]/g)) {
    if (/[A-Z]/.test(m[1])) out.add(m[1]);
  }
  for (const m of String(text).matchAll(/\bcode:\s*([A-Z0-9]{6,30})\b/gi)) {
    if (m[1] === m[1].toUpperCase() && /[A-Z]/.test(m[1])) out.add(m[1]);
  }
  return [...out];
}

// "…to receive X, Y and Z! 🎁" -> "X, Y and Z"
export function findReward(text) {
  const t = String(text).replace(/\s+/g, " ");
  const m = t.match(/\b(?:Pokémon TCG Live for|to (?:receive|unlock|claim|obtain|earn|get))\s+(.+?)(?:[!❇🎁🎈]|\.\s|Claim Now|$)/iu);
  if (!m) return "";
  const s = m[1].replace(/[\p{Extended_Pictographic}\uFE0F#]/gu, "").replace(/\s+/g, " ").trim();
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 160);
}

// Minutes to add to local time to get UTC. Pacific time without PST/PDT is
// worked out from the date itself.
function pacificOffset(y, mo, d) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "short" })
    .formatToParts(new Date(Date.UTC(y, mo, d, 18))).find((p) => p.type === "timeZoneName").value;
  return name === "PDT" ? 420 : 480;
}

// Finds "redeemable until February 4, 2027, at 9 a.m. PST" and returns ISO UTC,
// or null when no end date is stated. A missing year means the next time that
// date comes round after the post.
export function findEnd(text, postedAt) {
  const t = String(text).replace(/\s+/g, " ");
  const re = new RegExp(`\\b(?:until|before|expires?(?: on)?)\\b(.{0,45}?)\\b${MONTH_RE}\\s+(\\d{1,2})\\b(.{0,45})`, "gi");
  for (const m of t.matchAll(re)) {
    const mo = MONTHS.indexOf(m[2].toLowerCase());
    const d = Number(m[3]);
    if (d < 1 || d > 31) continue;
    const rest = m[4];
    const posted = new Date(postedAt);

    const ym = rest.match(/^\W{0,4}(20\d\d)\b/);
    let y = ym ? Number(ym[1]) : posted.getUTCFullYear();
    if (!ym && Date.UTC(y, mo, d + 1) < posted.getTime()) y++;

    const tm = rest.match(/(\d{1,2})(?::(\d\d))?\s*([ap])\.?\s?m\b/i);
    const h24 = rest.match(/\b(\d{1,2}):(\d\d)\s*UTC/i);
    let h = 9, min = 0;                       // the usual time when none is given
    if (tm) { h = (Number(tm[1]) % 12) + (/p/i.test(tm[3]) ? 12 : 0); min = Number(tm[2] || 0); }
    else if (h24) { h = Number(h24[1]); min = Number(h24[2]); }

    let off = pacificOffset(y, mo, d);
    if ((tm || h24) && /\b(UTC|GMT)\b/i.test(rest)) off = 0;

    const end = new Date(Date.UTC(y, mo, d, h, min + off));
    if (end.getTime() < posted.getTime()) continue;                    // misread
    if (end.getTime() - posted.getTime() > 400 * 86400000) continue;   // misread
    return end.toISOString();
  }
  return null;
}

// "The passcode will be shared on our social accounts soon": news that a code is
// coming. Returns the sentences, or "" when the text says nothing like that.
export function findNews(text) {
  const t = String(text).replace(/\s+/g, " ");
  const hits = t.split(/(?<=[.!?])\s+/).filter((s) =>
    /\bpasscodes?\b|\bnew code\b/i.test(s) &&
    /\bwill\b|\bsoon\b|stay tuned|keep an eye|look ?out|upcoming|coming|every (?:mon|tues|wednes|thurs|fri|satur|sun)day|throughout|enjoy|starting/i.test(s) &&
    !/expire|don't forget|don’t forget|known issue|disabl|redeem the (?:above|following)/i.test(s));
  if (!hits.length) return "";
  // Add the sentence before the first hit: it usually says what the reward is.
  const all = t.split(/(?<=[.!?])\s+/);
  const before = all[all.indexOf(hits[0]) - 1] || "";
  return [before.length < 200 ? before : "", ...new Set(hits)].join(" ").slice(0, 400).trim();
}

// The first day named in the news that is still ahead, as YYYY-MM-DD, or null.
export function findNewsDay(text, postedAt) {
  const posted = new Date(postedAt);
  for (const m of String(text).matchAll(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})\\b(?:,?\\s+(20\\d\\d))?`, "gi"))) {
    const mo = MONTHS.indexOf(m[1].toLowerCase()), d = Number(m[2]);
    if (d < 1 || d > 31) continue;
    let y = m[3] ? Number(m[3]) : posted.getUTCFullYear();
    if (!m[3] && Date.UTC(y, mo, d + 1) < posted.getTime()) y++;
    const t = Date.UTC(y, mo, d);
    if (t + 86400000 > posted.getTime() && t - posted.getTime() < 120 * 86400000) return new Date(t).toISOString().slice(0, 10);
  }
  return null;
}
