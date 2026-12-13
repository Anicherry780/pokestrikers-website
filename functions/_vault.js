// Server-side fill for the public "sets with codes available" numbers, so search
// engines see real content in the HTML instead of an empty, JS-filled table.
// Only aggregate counts are read. Codes themselves never leave the database here.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function loadVault(env) {
  const { results } = await env.DB.prepare(
    `SELECT COALESCE(NULLIF(TRIM(pack_name), ''), 'Random Pack') AS pack_name,
            COUNT(*) AS count,
            MAX(uploaded_at) AS last_updated
       FROM codes
      WHERE status = 'available'
      GROUP BY pack_name
      ORDER BY count DESC, pack_name ASC`
  ).all();
  const users = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  const packs = results || [];
  return { packs, total: packs.reduce((n, p) => n + p.count, 0), users: users ? users.n : 0 };
}

function ago(iso) {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// opts.rows: "name-count" (2 columns) or "name-count-ago" (3 columns).
// opts.text: { "#selector": "text" } replaced verbatim (escaped by the rewriter).
// opts.body: selector of the <tbody> to fill.
export function fillVault(response, data, opts) {
  let rw = new HTMLRewriter();

  for (const [sel, value] of Object.entries(opts.text || {})) {
    rw = rw.on(sel, { element(el) { el.setInnerContent(String(value)); } });
  }

  const cols = opts.rows === "name-count-ago" ? 3 : 2;
  const rows = data.packs.map((p) =>
    `<tr><td>${esc(p.pack_name)}</td><td><b style="color:var(--blue)">${p.count}</b></td>` +
    (cols === 3 ? `<td class="muted">${esc(ago(p.last_updated))}</td>` : "") + `</tr>`
  ).join("") ||
    `<tr><td colspan="${cols}" class="muted">The vault is empty right now. Check back soon.</td></tr>`;

  rw = rw.on(opts.body, {
    element(el) {
      el.setInnerContent(rows, { html: true });
      el.setAttribute("data-ssr", "1");
    },
  });

  const out = new Response(rw.transform(response).body, response);
  out.headers.set("Cache-Control", "public, max-age=60");
  return out;
}
