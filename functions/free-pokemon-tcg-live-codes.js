import { loadVault, fillVault } from "./_vault.js";

// Serves the static page with live set counts already in the HTML.
// If the database is unavailable the plain page is returned unchanged.
export async function onRequestGet({ env, next }) {
  const res = await next();
  if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return res;
  try {
    const data = await loadVault(env);
    const today = new Date().toISOString().slice(0, 10);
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
