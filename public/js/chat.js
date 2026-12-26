// Public chat: cards in a scrolling box, newest at the bottom. Anyone can read, logged-in users
// can post, like and reply. Polls for new messages rather than holding a socket open.
PS.mountHeader("chat");

const POLL_MS = 5000;
const FULL_EVERY = 6;      // every 6th poll re-reads the newest page: likes and deletions

const $ = (id) => document.getElementById(id);
const alertEl = $("alert"), feed = $("feed"), form = $("form"), input = $("body"), sendBtn = $("send");
const counter = $("counter"), statusEl = $("chat-status"), composer = $("composer"), starters = $("starters");
const search = $("search"), olderBtn = $("older"), pill = $("new-pill"), log = $("chat-log");

const me = PS.getUser();
const loggedIn = PS.isLoggedIn();
const headers = loggedIn ? { Authorization: `Bearer ${localStorage.getItem(PS.TOKEN_KEY)}` } : {};

let all = [];              // messages in the box, newest first (drawn the other way round)
let waiting = [];          // new ones held back while the reader is further up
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
  if (s < 60) return `${s} sec ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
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
        <b class="post-who">${name}${mine ? ' <span class="muted">(you)</span>' : ""}</b>
        ${m.is_admin ? '<span class="post-tag gold">Admin</span>' : ""}
        ${m.codes_shared ? `<span class="post-tag" title="Codes shared with the vault">🎁 ${m.codes_shared} shared</span>` : ""}
        ${me && me.is_admin ? `<button type="button" class="post-act post-del" data-do="delete" aria-label="Delete message from ${name}" title="Delete message">✕</button>` : ""}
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
  feed.innerHTML = list.length ? [...list].reverse().map(card).join("")
    : `<p class="feed-empty">${found ? "Nothing found. Try another word." : "💬 No messages yet. Say hello!"}</p>`;
  olderBtn.classList.toggle("hidden", !!found || !more);
}

// Newest messages are at the bottom, next to the box you write in.
const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
const newestId = () => (waiting[0] || all[0] || { id: 0 }).id;

function toEnd(smooth) {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  log.scrollTo({ top: log.scrollHeight, behavior: smooth && !calm ? "smooth" : "auto" });
}

function showWaiting() {
  if (!waiting.length) return;
  all = [...waiting, ...all];
  waiting = [];
  pill.classList.add("hidden");
  if (!found) draw();
}

function addNew(list) {
  const fresh = list.filter((m) => m.id > newestId());   // two polls can overlap
  if (!fresh.length) return;
  waiting = [...fresh, ...waiting];
  if (atEnd() && !found) { showWaiting(); return toEnd(true); }
  // Don't move the box under someone who is reading: offer a button instead.
  pill.textContent = `↓ ${waiting.length} new message${waiting.length === 1 ? "" : "s"}`;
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
  if (!found && JSON.stringify(all) !== before && !feed.contains(document.activeElement)) {
    const end = atEnd(), top = log.scrollTop;
    draw();
    if (end) toEnd(); else log.scrollTop = top;
  }
}

async function poll() {
  try {
    if (!polls) {
      const first = await load();
      all = first.list; more = first.full;
      if (!found) { draw(); toEnd(); }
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
    const top = log.scrollTop;
    draw();
    log.scrollTop = top;
  } catch (e) {
    PS.alert(alertEl, "error", e.message);
    btn.disabled = false;
  }
}

function reply(name) {
  if (!loggedIn) { location.href = "login.html"; return; }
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
    const fromEnd = log.scrollHeight - log.scrollTop;
    draw();
    log.scrollTop = log.scrollHeight - fromEnd;   // keep the same message in view
  } catch (e) { PS.alert(alertEl, "error", e.message); }
  finally { olderBtn.disabled = false; }
});

/* ================= search ================= */
let searchTimer;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = search.value.trim();
    if (!q) { found = null; showWaiting(); draw(); toEnd(); return; }
    try {
      const { list } = await load(`?q=${encodeURIComponent(q)}`);
      if (q !== search.value.trim()) return;   // a newer search is on its way
      found = list;
      draw();
      toEnd();
    } catch (e) { PS.alert(alertEl, "error", e.message); }
  }, 300);
});

/* ================= writing ================= */
pill.addEventListener("click", () => {
  if (found) { search.value = ""; found = null; }
  showWaiting();
  draw();
  toEnd(true);
});
log.addEventListener("scroll", () => {
  if (atEnd() && !found && waiting.length) { showWaiting(); toEnd(true); }
}, { passive: true });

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
    toEnd(true);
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
