// Public chat: a feed of cards, newest first. Anyone can read, logged-in users
// can post, like and reply. Polls for new messages rather than holding a socket open.
PS.mountHeader("chat");

const POLL_MS = 5000;
const FULL_EVERY = 6;      // every 6th poll re-reads the newest page: likes and deletions

const $ = (id) => document.getElementById(id);
const alertEl = $("alert"), feed = $("feed"), form = $("form"), input = $("body"), sendBtn = $("send");
const counter = $("counter"), statusEl = $("chat-status"), composer = $("composer"), starters = $("starters");
const search = $("search"), olderBtn = $("older"), pill = $("new-pill"), addBtn = $("add-btn");

const me = PS.getUser();
const loggedIn = PS.isLoggedIn();
const headers = loggedIn ? { Authorization: `Bearer ${localStorage.getItem(PS.TOKEN_KEY)}` } : {};

let all = [];              // messages in the feed, newest first
let waiting = [];          // new ones held back while the reader is further down
let found = null;          // search results, or null when not searching
let more = false;          // are there older messages on the server?
let polls = 0;

if (!loggedIn) {
  composer.classList.add("hidden");
  $("login-cta").classList.remove("hidden");
}

async function load(params = "") {
  const res = await fetch(`/api/chat${params}`, { cache: "no-store", headers });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error || "Couldn't load the chat.");
  return { list: (d.messages || []).reverse(), full: (d.messages || []).length >= d.page_size };
}

const ago = (iso) => {
  const d = new Date(iso), s = Math.floor((Date.now() - d) / 1000);
  if (isNaN(d.getTime())) return "";
  const say = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (s < 10) return "Just now";
  if (s < 60) return say(s, "second");
  if (s < 3600) return say(Math.floor(s / 60), "minute");
  if (s < 86400) return say(Math.floor(s / 3600), "hour");
  if (s < 7 * 86400) return say(Math.floor(s / 86400), "day");
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
};

// Each person always gets the same avatar colour.
const hue = (name) => [...String(name).toLowerCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

const LIKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v11H3V10zM7 10l4-8c1.700 0 3 1.300 3 3v4h5.500a2 2 0 0 1 2 2.300l-1.300 8a2 2 0 0 1-2 1.700H7"/></svg>';
const REPLY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2"/></svg>';

function card(m) {
  const name = PS.esc(m.username);
  const mine = me && m.username === me.username;
  return `
    <article class="post${m.is_admin ? " by-admin" : ""}" data-id="${m.id}">
      <header class="post-head">
        <span class="post-ava" style="--h:${hue(m.username)}" aria-hidden="true">${PS.esc((m.username[0] || "?").toUpperCase())}</span>
        <div class="post-who">
          <b>${name}${mine ? ' <span class="muted">(you)</span>' : ""}</b>
          <span class="post-tags">
            <span class="post-tag${m.is_admin ? " gold" : ""}">${m.is_admin ? "⭐ Admin" : "Trainer"}</span>
            ${m.codes_shared ? `<span class="post-tag">🎁 ${m.codes_shared} code${m.codes_shared === 1 ? "" : "s"} shared</span>` : ""}
          </span>
        </div>
        ${me && me.is_admin ? `<button type="button" class="post-del" data-do="delete" aria-label="Delete message from ${name}" title="Delete message">✕</button>` : ""}
      </header>
      <p class="post-body">${PS.esc(m.body)}</p>
      <footer class="post-foot">
        <time datetime="${PS.esc(m.created_at)}">${PS.esc(ago(m.created_at))}</time>
        <button type="button" class="post-act" data-do="like" aria-pressed="${!!m.liked}" aria-label="Like" title="Like">${LIKE}<span>${m.likes || ""}</span></button>
        <button type="button" class="post-act" data-do="reply" aria-label="Reply to ${name}" title="Reply">${REPLY}</button>
      </footer>
    </article>`;
}

function draw() {
  const list = found || all;
  feed.innerHTML = list.length ? list.map(card).join("")
    : `<p class="feed-empty">${found ? "Nothing found. Try another word." : "💬 No messages yet. Say hello!"}</p>`;
  olderBtn.classList.toggle("hidden", !!found || !more);
}

function showWaiting() {
  if (!waiting.length) return;
  all = [...waiting, ...all];
  waiting = [];
  pill.classList.add("hidden");
  if (!found) draw();
}

const nearTop = () => window.scrollY < 200;
const newestId = () => (waiting[0] || all[0] || { id: 0 }).id;

function addNew(list) {
  const fresh = list.filter((m) => m.id > newestId());   // two polls can overlap
  if (!fresh.length) return;
  waiting = [...fresh, ...waiting];
  if (nearTop() && !found) return showWaiting();
  // Don't move the page under someone who is reading: offer a button instead.
  pill.textContent = `↑ ${waiting.length} new message${waiting.length === 1 ? "" : "s"}`;
  pill.classList.remove("hidden");
}

// Take likes and deletions from a fresh copy of the newest page.
function refresh({ list, full }) {
  const by = new Map(list.map((m) => [m.id, m]));
  const from = full ? list[list.length - 1].id : 0;
  const before = JSON.stringify(all);
  const keep = (arr) => arr.filter((m) => m.id < from || by.has(m.id)).map((m) => by.get(m.id) || m);
  addNew(list);
  all = keep(all);
  waiting = keep(waiting);
  if (!waiting.length) pill.classList.add("hidden");
  if (!found && JSON.stringify(all) !== before && !feed.contains(document.activeElement)) draw();
}

async function poll() {
  try {
    if (!polls) {
      const first = await load();
      all = first.list; more = first.full;
      if (!found) draw();
    } else if (polls % FULL_EVERY === 0) {
      refresh(await load());
    } else {
      addNew((await load(`?since=${newestId()}`)).list);
    }
    polls++;
    statusEl.textContent = "live";
    statusEl.classList.add("on");
  } catch (e) {
    statusEl.textContent = "reconnecting…";
    statusEl.classList.remove("on");
  }
  feed.querySelectorAll("time").forEach((t) => { t.textContent = ago(t.dateTime); });
}

function goTop(focus) {
  showWaiting();
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
  if (focus && loggedIn) input.focus({ preventScroll: true });
}

/* ================= card buttons ================= */
const everywhere = (id, change) => [all, waiting, found || []].forEach((arr) => arr.filter((m) => m.id === id).forEach(change));

async function like(id, btn) {
  if (!loggedIn) { location.href = "login.html"; return; }
  const on = btn.getAttribute("aria-pressed") !== "true";
  btn.disabled = true;
  try {
    const d = await PS.api(`/api/chat/${id}`, { method: "POST", body: { like: on } });
    everywhere(id, (m) => { m.liked = d.liked ? 1 : 0; m.likes = d.likes; });
    btn.setAttribute("aria-pressed", String(d.liked));
    btn.querySelector("span").textContent = d.likes || "";
  } catch (e) {
    PS.alert(alertEl, "error", e.message);
    goTop();
  } finally { btn.disabled = false; }
}

async function remove(id, btn) {
  if (!confirm("Delete this message?")) return;
  btn.disabled = true;
  try {
    await PS.api(`/api/chat/${id}`, { method: "DELETE" });
    const keep = (m) => m.id !== id;
    all = all.filter(keep);
    if (found) found = found.filter(keep);
    draw();
  } catch (e) {
    PS.alert(alertEl, "error", e.message);
    btn.disabled = false;
    goTop();
  }
}

function reply(name) {
  if (!loggedIn) { location.href = "login.html"; return; }
  goTop();
  const tag = `@${name} `;
  if (!input.value.startsWith(tag)) input.value = (tag + input.value).slice(0, 300);
  typed();
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}

feed.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-do]");
  if (!btn) return;
  const id = Number(btn.closest(".post").dataset.id);
  const m = [...(found || []), ...all].find((x) => x.id === id);
  if (btn.dataset.do === "like") like(id, btn);
  else if (btn.dataset.do === "delete") remove(id, btn);
  else if (m) reply(m.username);
});

olderBtn.addEventListener("click", async () => {
  olderBtn.disabled = true;
  try {
    const page = await load(`?before=${all[all.length - 1].id}`);
    all = [...all, ...page.list];
    more = page.full;
    draw();
  } catch (e) { PS.alert(alertEl, "error", e.message); goTop(); }
  finally { olderBtn.disabled = false; }
});

/* ================= search ================= */
let searchTimer;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = search.value.trim();
    if (!q) { found = null; showWaiting(); draw(); return; }
    try {
      const { list } = await load(`?q=${encodeURIComponent(q)}`);
      if (q !== search.value.trim()) return;   // a newer search is on its way
      found = list;
      draw();
    } catch (e) { PS.alert(alertEl, "error", e.message); }
  }, 300);
});

/* ================= writing ================= */
pill.addEventListener("click", () => {
  if (found) { search.value = ""; found = null; draw(); }
  goTop();
});
addBtn.addEventListener("click", () => goTop(true));
new IntersectionObserver(([e]) => addBtn.classList.toggle("hidden", e.isIntersecting))
  .observe(loggedIn ? composer : $("login-cta"));
window.addEventListener("scroll", () => { if (nearTop() && !found) showWaiting(); }, { passive: true });

// Message ideas show only while the box is empty.
function typed() {
  counter.textContent = input.value.length;
  starters.classList.toggle("empty", input.value.length > 0);
}
input.addEventListener("input", typed);
starters.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) insertText(b.textContent);
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  PS.clearAlert(alertEl);
  const body = input.value.trim();
  if (!body) return;

  sendBtn.disabled = true;
  try {
    await PS.api("/api/chat", { method: "POST", body: { body } });
    input.value = "";
    typed();
    if (found) { search.value = ""; found = null; draw(); }
    await poll();
    showWaiting();
  } catch (err) {
    PS.alert(alertEl, "error", err.message);
  } finally {
    sendBtn.disabled = false;
    input.focus();
  }
});

/* ================= emoji picker ================= */
const EMOJI = [
  "😀","😄","😁","😂","🤣","😊","😍","🤩","😎","🤔","😮","😢","😭","😤","😡","🥳",
  "👍","👎","👏","🙌","🙏","💪","🤝","✌️","🫡","👀","🔥","✨","⭐","🌟","💫","⚡",
  "❤️","🧡","💛","💚","💙","💜","🖤","💯","🎉","🎊","🎁","🏆","🥇","💎","👑","🪙",
  "🎴","🃏","📦","🛒","💰","🤑","🎯","🎲","🧧","🔮","🗝️","🚀","💥","🌈","☀️","🌙",
  "🐉","🦅","🐺","🦊","🐢","🦈","🐍","🕷️","🦇","🐲","🌊","🍀","🌋","❄️","🪐","🌀",
];

const emojiBtn   = document.getElementById("emoji-btn");
const emojiPanel = document.getElementById("emoji-panel");

emojiPanel.innerHTML = EMOJI
  .map((e) => `<button type="button" class="emoji-pick" data-e="${e}">${e}</button>`)
  .join("");

function insertText(ch) {
  const start = input.selectionStart ?? input.value.length;
  const end   = input.selectionEnd ?? input.value.length;
  const next  = input.value.slice(0, start) + ch + input.value.slice(end);

  if (next.length > 300) return;          // respect the server's cap
  input.value = next;
  typed();
  const caret = start + ch.length;
  input.focus();
  input.setSelectionRange(caret, caret);
}

emojiPanel.querySelectorAll(".emoji-pick").forEach((b) => {
  b.addEventListener("click", () => insertText(b.dataset.e));
});

emojiBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const open = emojiPanel.classList.toggle("hidden") === false;
  emojiBtn.setAttribute("aria-expanded", String(open));
});
emojiPanel.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => {
  emojiPanel.classList.add("hidden");
  emojiBtn.setAttribute("aria-expanded", "false");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    emojiPanel.classList.add("hidden");
    emojiBtn.setAttribute("aria-expanded", "false");
  }
});

poll();
setInterval(poll, POLL_MS);
