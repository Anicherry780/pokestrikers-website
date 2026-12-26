import { loadVault, fillVault } from "./_vault.js";
import { fillPublic } from "./_public.js";

// Homepage: static page with the live stats and vault table pre-filled for crawlers.
// The page's own script still refreshes them every minute. Any failure here falls
// back to the untouched static page.
export async function onRequestGet({ env, next }) {
  const page = await next();
  if (!page.ok || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  const res = await fillPublic(page, env);
  try {
    const data = await loadVault(env);
    return fillVault(res, data, {
      body: "#vault-table tbody",
      rows: "name-count-ago",
      text: { "#code-count": data.total, "#user-count": data.users },
    });
  } catch {
    return res;
  }
}
