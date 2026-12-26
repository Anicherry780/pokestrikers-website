// Shared client helpers for PokeStrikers.
const PS = {
  TOKEN_KEY: "ps_token",
  USER_KEY: "ps_user",

  getToken() { return localStorage.getItem(this.TOKEN_KEY); },
  getUser() {
    try { return JSON.parse(localStorage.getItem(this.USER_KEY) || "null"); }
    catch { return null; }
  },
  setAuth(token, user) {
    localStorage.setItem(this.TOKEN_KEY, token);
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
  },
  logout() {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
    location.href = "index.html";
  },
  isLoggedIn() { return !!this.getToken(); },

  // fetch wrapper that attaches the bearer token and parses JSON
  async api(path, { method = "GET", body } = {}) {
    const headers = { "Content-Type": "application/json" };
    const token = this.getToken();
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401) {
      // token invalid/expired — bounce to login
      this.logout();
      throw new Error(data.error || "Session expired. Please log in again.");
    }
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  },

  // require login or redirect
  requireAuth() {
    if (!this.isLoggedIn()) { location.href = "login.html"; return false; }
    return true;
  },

  // ----- UI helpers -----
  alert(el, type, msg) {
    el.className = "alert show " + type;
    el.textContent = msg;
  },
  clearAlert(el) { el.className = "alert"; el.textContent = ""; },

  fmtTime(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  },

  // HH:MM:SS, for the 24h claim cooldown.
  fmtClock(ms) {
    let s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600); s %= 3600;
    const m = Math.floor(s / 60); const r = s % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  },

  // Format a raw promo code into XXX-XXXX-XXX-XXX (groups of 3,4,3,3).
  formatCode(raw) {
    const clean = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 13);
    const groups = [3, 4, 3, 3];
    let out = "", i = 0;
    for (const g of groups) {
      if (i >= clean.length) break;
      out += (out ? "-" : "") + clean.slice(i, i + g);
      i += g;
    }
    return out;
  },

  // Attach live auto-formatting (dashes insert themselves as the user types).
  attachCodeFormatter(input) {
    if (!input) return;
    input.setAttribute("maxlength", "16");          // 13 chars + 3 dashes
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("spellcheck", "false");
    input.addEventListener("input", () => {
      const atEnd = input.selectionStart === input.value.length;
      input.value = this.formatCode(input.value);
      if (atEnd) input.setSelectionRange(input.value.length, input.value.length);
    });
  },

  // escape untrusted text before putting it in innerHTML
  esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  },

  // "3m ago" / "2h ago" / "5d ago" — for notifications and the vault table.
  fmtAgo(iso) {
    const t = new Date(iso).getTime();
    if (isNaN(t)) return "";
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  },

  // build the standard header; pass current page name to mark nav
  mountHeader(active) {
    const user = this.getUser();
    const header = document.createElement("header");
    header.className = "site-header";
    const loggedIn = this.isLoggedIn();
    const isAdmin = !!(user && user.is_admin);
    const uname = user && user.username ? user.username : "";
    header.className = "site-header" + (loggedIn ? " is-in" : "");

    // One drawer item. `key` marks the page you are on.
    const item = (href, icon, label, key, extra = "") =>
      `<a class="drawer-item${active === key ? " active" : ""}${extra}" href="${href}">` +
      `<span class="di">${icon}</span><span class="dl">${label}</span></a>`;
    const section = (title, items) =>
      `<div class="drawer-sec"><div class="drawer-title">${title}</div>${items.join("")}</div>`;

    let drawerBody, rowNav = "", bell = "", cta = "";
    if (loggedIn) {
      drawerBody = `
        <a class="drawer-me" href="profile.html">
          <span class="avatar">${this.esc((uname[0] || "?").toUpperCase())}</span>
          <span class="who"><b>@${this.esc(uname)}</b><small>View your profile</small></span>
        </a>` +
        section("Your vault", [
          item("dashboard.html", "🏠", "Dashboard", "dashboard"),
          item("dashboard.html#upload", "📤", "Share a code", "upload"),
          item("status.html", "🔍", "Check a code", "status"),
          item("/leaderboard", "🏆", "Top donors", "leaderboard"),
        ]) +
        section("Community", [
          item("/free-pokemon-tcg-live-codes", "🎴", "Free codes", "free"),
          item("chat.html", "💬", "Chat", "chat"),
          item("notifications.html", "🔔", "Notifications", "notifications"),
        ]) +
        section("Help", [
          item("/how-to-redeem-pokemon-tcg-live-codes", "📖", "How to redeem a code", "guide"),
          item("/faq", "❓", "FAQ", "faq"),
        ]) +
        (isAdmin ? section("Admin", [item("admin.html", "🛠️", "Admin panel", "admin")]) : "") +
        section("Account", [
          item("profile.html", "👤", "Your profile", "profile"),
          `<a class="drawer-item danger" href="#" id="ps-logout"><span class="di">🚪</span><span class="dl">Log out</span></a>`,
        ]);
      // The bell stays outside the menu so it is always one tap away.
      bell = `
        <span class="bell-wrap">
          <button class="bell" id="ps-bell" aria-label="Notifications" aria-expanded="false">
            🔔<span class="bell-badge hidden" id="ps-bell-badge">0</span>
          </button>
          <div class="bell-menu hidden" id="ps-bell-menu"></div>
        </span>`;
    } else {
      drawerBody = `
        <div class="drawer-join">
          <b>Free Pokémon TCG Live codes</b>
          <small>Join the community vault. No email needed.</small>
          <a class="btn block" href="register.html">Create free account</a>
          <a class="btn ghost block" href="login.html">Log in</a>
        </div>` +
        section("Explore", [
          item("/free-pokemon-tcg-live-codes", "🎴", "Free codes", "free"),
          item("status.html", "🔍", "Check a code", "status"),
          item("/leaderboard", "🏆", "Top donors", "leaderboard"),
          item("chat.html", "💬", "Chat", "chat"),
        ]) +
        section("Help", [
          item("/how-to-redeem-pokemon-tcg-live-codes", "📖", "How to redeem a code", "guide"),
          item("/faq", "❓", "FAQ", "faq"),
        ]);
      // Wide screens keep a plain row of links for visitors; phones use the drawer.
      rowNav = `<nav class="nav row-nav" aria-label="Main">
        <a href="/free-pokemon-tcg-live-codes"${active === "free" ? ' style="color:var(--blue)"' : ""}>Free Codes</a>
        <a href="/how-to-redeem-pokemon-tcg-live-codes"${active === "guide" ? ' style="color:var(--blue)"' : ""}>Guide</a>
        <a href="/faq"${active === "faq" ? ' style="color:var(--blue)"' : ""}>FAQ</a>
        <a href="status.html"${active === "status" ? ' style="color:var(--blue)"' : ""}>Check Code</a>
        <a href="chat.html"${active === "chat" ? ' style="color:var(--blue)"' : ""}>Chat</a>
        <a href="login.html">Log in</a>
        <a class="btn small" href="register.html">Sign up</a>
      </nav>`;
      cta = `<a class="btn small head-cta" href="register.html">Sign up</a>`;
    }

    header.innerHTML = `
      <div class="head-left">
        <button class="menu-btn" id="ps-menu-btn" type="button" aria-label="Open menu"
                aria-expanded="false" aria-controls="ps-nav"><i></i><i></i><i></i></button>
        <a class="brand" href="${loggedIn ? "dashboard.html" : "index.html"}">
          <span class="logo">P</span>
          <span class="name">Poke<b>Strikers</b></span>
        </a>
      </div>
      <div class="head-actions">${rowNav}${bell}${cta}</div>`;
    document.body.prepend(header);

    // Slide-in menu (Facebook style): dimmed page behind, panel on the left.
    const overlay = document.createElement("div");
    overlay.className = "drawer-overlay";
    const drawer = document.createElement("aside");
    drawer.className = "drawer";
    drawer.id = "ps-nav";
    drawer.setAttribute("aria-label", "Menu");
    drawer.innerHTML = `
      <div class="drawer-head">
        <span class="drawer-brand"><span class="logo">P</span><span>Poke<b>Strikers</b></span></span>
        <button class="drawer-close" type="button" aria-label="Close menu">✕</button>
      </div>
      <div class="drawer-scroll">${drawerBody}
        <div class="drawer-foot">
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms &amp; legal</a>
          <div>Unofficial fan project. Not affiliated with Nintendo, Creatures, GAME FREAK or The Pokémon Company.</div>
        </div>
      </div>`;
    document.body.append(overlay, drawer);

    const menuBtn = header.querySelector("#ps-menu-btn");
    const setMenu = (open) => {
      drawer.classList.toggle("open", open);
      overlay.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      document.body.style.overflow = open ? "hidden" : "";   // do not scroll the page behind the menu
    };
    menuBtn.addEventListener("click", () => setMenu(!drawer.classList.contains("open")));
    overlay.addEventListener("click", () => setMenu(false));
    drawer.querySelector(".drawer-close").addEventListener("click", () => setMenu(false));
    drawer.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
    // Rotating a tablet / resizing past the breakpoint can hide the button: close the menu then.
    window.addEventListener("resize", () => { if (getComputedStyle(menuBtn).display === "none") setMenu(false); });

    const lo = document.getElementById("ps-logout");
    if (lo) lo.addEventListener("click", (e) => { e.preventDefault(); this.logout(); });
    if (loggedIn) this.initBell();
  },

  // ----- notification bell -----
  initBell() {
    const bell  = document.getElementById("ps-bell");
    const badge = document.getElementById("ps-bell-badge");
    const menu  = document.getElementById("ps-bell-menu");
    if (!bell || !menu) return;

    const render = (list) => {
      if (!list.length) {
        menu.innerHTML = `<div class="bell-empty muted">No notifications yet. Follow a set on the
          <a class="link" href="notifications.html">Notifications</a> page to get alerts.</div>`;
        return;
      }
      menu.innerHTML = list.map((n) => `
        <button class="bell-item${n.is_read ? "" : " unread"}" data-id="${n.id}">
          <span class="bell-msg">${this.esc(n.message)}</span>
          <span class="bell-time muted">${this.fmtAgo(n.created_at)}</span>
        </button>`).join("");

      menu.querySelectorAll(".bell-item").forEach((b) => {
        b.addEventListener("click", async () => {
          try { await this.api("/api/notifications/read", { method: "POST", body: { id: b.dataset.id } }); }
          catch {}
          const n = list.find((x) => String(x.id) === b.dataset.id);
          location.href = n && n.pack_name === "Public codes" ? "admin.html#public" : "dashboard.html";
        });
      });
    };

    const load = async () => {
      try {
        const d = await this.api("/api/notifications");
        badge.textContent = d.unread > 9 ? "9+" : d.unread;
        badge.classList.toggle("hidden", !d.unread);
        render(d.notifications || []);
      } catch { /* stay quiet in the navbar */ }
    };

    bell.addEventListener("click", async (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle("hidden") === false;
      bell.setAttribute("aria-expanded", String(open));
      if (open) {
        await load();
        // Opening the bell clears the badge; individual rows stay styled unread
        // until the list is reloaded.
        try {
          await this.api("/api/notifications/read", { method: "POST" });
          badge.classList.add("hidden");
        } catch {}
      }
    });
    document.addEventListener("click", () => {
      menu.classList.add("hidden");
      bell.setAttribute("aria-expanded", "false");
    });
    menu.addEventListener("click", (e) => e.stopPropagation());

    load();
    setInterval(load, 60000);
  },

  // ----- site config (js/site-config.js) -----
  cfg() { return typeof SITE !== "undefined" ? SITE : { url: location.origin, socials: {}, analytics: {} }; },

  // ----- analytics (privacy-friendly, off until a provider is set in site-config.js) -----
  loadAnalytics() {
    const a = this.cfg().analytics || {};
    const add = (src, attrs) => {
      const s = document.createElement("script");
      s.defer = true; s.src = src;
      for (const k in attrs) s.setAttribute(k, attrs[k]);
      document.head.appendChild(s);
    };
    if (a.provider === "plausible" && a.plausible && a.plausible.domain) {
      window.plausible = window.plausible || function () { (window.plausible.q = window.plausible.q || []).push(arguments); };
      add(a.plausible.src, { "data-domain": a.plausible.domain });
    } else if (a.provider === "umami" && a.umami && a.umami.websiteId) {
      add(a.umami.src, { "data-website-id": a.umami.websiteId });
    }
  },

  // Custom event, e.g. PS.track("claim", { set: "Delta Reign" }). Silent no-op when analytics is off.
  track(name, props) {
    try {
      const p = (this.cfg().analytics || {}).provider;
      if (p === "plausible" && window.plausible) window.plausible(name, props ? { props } : undefined);
      else if (p === "umami" && window.umami) window.umami.track(name, props);
    } catch {}
  },

  // First-touch UTM tags, remembered so a signup a few pages later can still be attributed.
  captureUtm() {
    try {
      const q = new URLSearchParams(location.search);
      const found = {};
      for (const k of ["utm_source", "utm_medium", "utm_campaign"]) {
        const v = (q.get(k) || "").slice(0, 60);
        if (v) found[k] = v;
      }
      if (Object.keys(found).length && !localStorage.getItem("ps_utm"))
        localStorage.setItem("ps_utm", JSON.stringify(found));

      // Referral link (?ref=username). First one wins, so a later link can't steal the credit.
      const ref = (q.get("ref") || "").trim();
      if (/^[A-Za-z0-9_]{3,20}$/.test(ref) && !localStorage.getItem("ps_ref"))
        localStorage.setItem("ps_ref", ref);
    } catch {}
  },
  getRef() {
    try { return localStorage.getItem("ps_ref") || ""; } catch { return ""; }
  },
  getUtm() {
    try { return JSON.parse(localStorage.getItem("ps_utm") || "{}"); } catch { return {}; }
  },

  // ----- sharing -----
  // `source` becomes utm_source so analytics shows which platform a visit came from.
  shareUrl(source, campaign) {
    const u = new URL(this.cfg().url + "/");
    u.searchParams.set("utm_source", source);
    u.searchParams.set("utm_medium", "social");
    u.searchParams.set("utm_campaign", campaign || "share");
    // Logged-in members share their own referral link.
    const me = this.getUser();
    if (me && me.username) u.searchParams.set("ref", me.username);
    return u.toString();
  },

  // Fills `container` with share buttons. Never includes a promo code in the message.
  mountShare(container, campaign, customText) {
    if (!container) return;
    const text = customText || this.cfg().shareText || "Free Pokémon TCG Live promo codes on PokeStrikers:";
    const enc = encodeURIComponent;
    const targets = [
      ["Reddit",   "reddit",   (u) => `https://www.reddit.com/submit?url=${enc(u)}&title=${enc(text)}`],
      ["X",        "x",        (u) => `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(u)}`],
      ["WhatsApp", "whatsapp", (u) => `https://wa.me/?text=${enc(text + " " + u)}`],
      ["Telegram", "telegram", (u) => `https://t.me/share/url?url=${enc(u)}&text=${enc(text)}`],
      ["Facebook", "facebook", (u) => `https://www.facebook.com/sharer/sharer.php?u=${enc(u)}`],
      ["Bluesky",  "bluesky",  (u) => `https://bsky.app/intent/compose?text=${enc(text + " " + u)}`],
    ];
    container.innerHTML = targets.map(([label, src, mk]) =>
      `<a class="btn ghost small" target="_blank" rel="noopener" data-share="${src}" href="${this.esc(mk(this.shareUrl(src, campaign)))}">${label}</a>`
    ).join("") +
      `<button class="btn ghost small" type="button" data-share="copy">Copy link (Discord, DMs)</button>`;

    container.addEventListener("click", async (e) => {
      const el = e.target.closest("[data-share]");
      if (!el) return;
      const platform = el.dataset.share;
      this.track("share", { platform, campaign: campaign || "share" });
      if (platform !== "copy") return;
      const link = this.shareUrl("copy", campaign);
      try { await navigator.clipboard.writeText(`${text} ${link}`); el.textContent = "Copied!"; }
      catch { window.prompt("Copy this message:", `${text} ${link}`); }
      setTimeout(() => { el.textContent = "Copy link (Discord, DMs)"; }, 2000);
    });
  },

  // Footer on every page: site links, social links (only the ones filled in), and the
  // not-affiliated disclaimer.
  mountLegalFooter() {
    if (document.getElementById("ps-legal")) return;
    const names = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok", discord: "Discord",
                    x: "X", bluesky: "Bluesky", reddit: "Reddit" };
    const socials = this.cfg().socials || {};
    const social = Object.keys(names).filter((k) => /^https?:\/\//.test(socials[k] || ""))
      .map((k) => `<a href="${this.esc(socials[k])}" target="_blank" rel="noopener me">${names[k]}</a>`).join("");

    const p = document.createElement("footer");
    p.id = "ps-legal";
    p.className = "legal-foot";
    p.innerHTML =
      `<nav class="foot-links" aria-label="Site">` +
        `<a href="/how-to-redeem-pokemon-tcg-live-codes">How to redeem</a>` +
        `<a href="/free-pokemon-tcg-live-codes">Free codes</a>` +
        `<a href="/faq">FAQ</a>` +
        `<a href="/leaderboard">Top donors</a>` +
        `<a href="status.html">Check a code</a>` +
        `<a href="privacy.html">Privacy</a>` +
        `<a href="terms.html">Terms &amp; legal</a>` +
      `</nav>` +
      (social ? `<div class="social-links">${social}</div>` : "") +
      `Unofficial fan project. Not affiliated with Nintendo, Creatures, GAME FREAK or The Pokémon Company.`;
    document.body.appendChild(p);
  },
};

PS.captureUtm();
PS.loadAnalytics();

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => PS.mountLegalFooter());
} else {
  PS.mountLegalFooter();
}

// Copy buttons on public codes (homepage, free codes page, admin panel).
document.addEventListener("click", async (e) => {
  const btn = e.target.closest && e.target.closest("[data-copy]");
  if (!btn) return;
  try { await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent = "Copied!"; }
  catch { btn.textContent = "Select the code to copy"; }
  setTimeout(() => { btn.textContent = "Copy"; }, 1800);
});
