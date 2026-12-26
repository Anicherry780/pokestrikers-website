import { loadVault, fillVault } from "./_vault.js";
import { fillPublic } from "./_public.js";

// Serves the static page with live set counts already in the HTML.
// If the database is unavailable the plain page is returned unchanged.
// Public codes disappear at their exact end time.
export async function onRequestGet({ env, next }) {
  const page = await next();
  if (!page.ok || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  const today = new Date().toISOString().slice(0, 10);
  const res = await fillPublic(page, env);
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
