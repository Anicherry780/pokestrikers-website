import { loadVault, fillVault } from "./_vault.js";

// Serves the static page with live set counts already in the HTML.
// If the database is unavailable the plain page is returned unchanged.
// Public codes past their data-ends date are always removed.
export async function onRequestGet({ env, next }) {
  const page = await next();
  if (!page.ok || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  const today = new Date().toISOString().slice(0, 10);
  const res = new HTMLRewriter().on("tr[data-ends]", {
    element(el) { if (el.getAttribute("data-ends") < today) el.remove(); },
  }).transform(page);
  try {
    const data = await loadVault(env);
    return fillVault(res, data, {
      body: "#vault-body",
      rows: "name-count",
      text: {
        "#sr-total": data.total,
        "#sr-sets": data.packs.length,
        "#sr-checked": today,
      },
    });
  } catch {
    return res;
  }
}
