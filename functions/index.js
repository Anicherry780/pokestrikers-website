import { loadVault, fillVault } from "./_vault.js";

// Homepage: static page with the live stats and vault table pre-filled for crawlers.
// The page's own script still refreshes them every minute. Any failure here falls
// back to the untouched static page.
export async function onRequestGet({ env, next }) {
  const res = await next();
  if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return res;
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
