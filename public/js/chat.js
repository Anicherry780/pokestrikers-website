// Public chat: anyone can read, logged-in users can post. Polls for new
// messages rather than holding a socket open.
PS.mountHeader("chat");

const POLL_MS = 5000;

const alertEl   = document.getElementById("alert");
const log       = document.getElementById("chat-log");
const form      = document.getElementById("form");
const input     = document.getElementById("body");
const sendBtn   = document.getElementById("send");
const counter   = document.getElementById("counter");
const statusEl  = document.getElementById("chat-status");
const composer  = document.getElementById("composer");
const loginCta  = document.getElementById("login-cta");

const me = PS.getUser();
let lastId = 0;
let firstLoad = true;

if (!PS.isLoggedIn()) {
  composer.classList.add("hidden");
  loginCta.classList.remove("hidden");
}

const list = document.getElementById("chat-list");
const manageBtn = document.getElementById("chat-manage");
let all = [];           // messages kept on the page, oldest first
let managing = false;   // admin only: scroll through the messages and delete

const KEEP = 200;
const GROUP_MS = 5 * 60 * 1000;   // same person within 5 minutes = one block

// A time for today's messages, a short date for older ones.
const when = (iso) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" });
};

// Each person always gets the same avatar colour.
const hue = (name) => [...String(name).toLowerCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

// The box does not scroll: messages sit at the bottom, move up as new ones come
// in and fade out at the top. The ones that are gone can't be tabbed to either.
function hideGone() {
  const top = log.getBoundingClientRect().top;
  list.querySelectorAll(".chat-msg").forEach((el) => {
    el.style.visibility = !managing && el.getBoundingClientRect().bottom <= top ? "hidden" : "";
  });
}
window.addEventListener("resize", hideGone);

function draw() {
  if (!all.length) {
    list.innerHTML = `<div class="chat-empty"><span>💬</span><p>No messages yet. Say hello!</p></div>`;
    return;
  }
  let html = "", prev = null;
  for (const m of all) {
    const mine = me && m.username === me.username;
    const more = prev && prev.username === m.username &&
      new Date(m.created_at) - new Date(prev.created_at) < GROUP_MS;
    html += `
      <div class="chat-msg${mine ? " mine" : ""}${more ? " more" : ""}${m.is_admin ? " by-admin" : ""}">
        ${more ? `<span class="chat-ava-gap"></span>`
          : `<span class="chat-ava" style="--h:${hue(m.username)}" aria-hidden="true">${PS.esc((m.username[0] || "?").toUpperCase())}</span>`}
        <div class="chat-main">
          ${more ? "" : `<div class="chat-meta">
            <button type="button" class="chat-user" data-user="${PS.esc(m.username)}" title="Mention @${PS.esc(m.username)}">${mine ? "You" : PS.esc(m.username)}</button>
            ${m.is_admin ? '<span class="chat-badge">admin</span>' : ""}
            <span class="chat-time">${PS.esc(when(m.created_at))}</span>
          </div>`}
          <div class="chat-line">
            <div class="chat-body" title="${PS.esc(when(m.created_at))}">${PS.esc(m.body)}</div>
            ${managing ? `<button type="button" class="chat-del" data-id="${m.id}" title="Delete message" aria-label="Delete message">✕</button>` : ""}
          </div>
        </div>
      </div>`;
    prev = m;
  }
  list.innerHTML = html;
}

function render(messages) {
  const fresh = messages.filter((m) => m.id > lastId);   // two polls can overlap
  if (!fresh.length) return;
  all.push(...fresh);
  all = all.slice(-KEEP);
  lastId = fresh[fresh.length - 1].id;

  if (managing) {                      // don't move the list while the admin reads it
    const top = log.scrollTop;
    draw();
    log.scrollTop = top;
    return;
  }

  const before = list.offsetHeight;
  draw();
  const grew = Math.min(list.offsetHeight - before, log.clientHeight);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (firstLoad || calm || grew <= 0 || !list.animate) return hideGone();
  list.animate([{ transform: `translateY(${grew}px)` }, { transform: "none" }], { duration: 350, easing: "ease-out" })
    .finished.then(hideGone, () => {});
}

// Messages leave the screen on their own, so the admin needs a way to reach
// older ones and delete them.
if (me && me.is_admin) {
  manageBtn.classList.remove("hidden");
  manageBtn.addEventListener("click", () => {
    managing = !managing;
    log.classList.toggle("managing", managing);
    manageBtn.setAttribute("aria-pressed", String(managing));
    manageBtn.textContent = managing ? "Done" : "Manage";
    draw();
    log.scrollTop = managing ? log.scrollHeight : 0;
    hideGone();
  });
}

log.addEventListener("click", (e) => {
  const del = e.target.closest(".chat-del");
  if (del) return remove(del.dataset.id, del);
  const user = e.target.closest(".chat-user");
  if (user && PS.isLoggedIn() && !(me && user.dataset.user === me.username)) insertText(`@${user.dataset.user} `);
});

async function remove(id, btn) {
  if (!confirm("Delete this message?")) return;
  btn.disabled = true;
  try {
    await PS.api(`/api/chat/${id}`, { method: "DELETE" });
    all = all.filter((m) => String(m.id) !== String(id));
    const top = log.scrollTop;
    draw();
    log.scrollTop = top;
  } catch (e) {
    PS.alert(alertEl, "error", e.message);
    btn.disabled = false;
  }
}

async function poll() {
  try {
    const res = await fetch(`/api/chat${lastId ? "?since=" + lastId : ""}`, { cache: "no-store" });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "Couldn't load the chat.");

    if (firstLoad && !(d.messages || []).length) {
      draw();
      firstLoad = false;
    } else if ((d.messages || []).length) {
      render(d.messages);
      firstLoad = false;
    }
    statusEl.textContent = "live";
    statusEl.classList.add("on");
  } catch (e) {
    statusEl.textContent = "reconnecting…";
    statusEl.classList.remove("on");
  }
}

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
    await poll();
  } catch (err) {
    PS.alert(alertEl, "error", err.message);
  } finally {
    sendBtn.disabled = false;
    input.focus();
  }
});

// Message ideas show only while the box is empty.
const starters = document.getElementById("starters");
function typed() {
  counter.textContent = input.value.length;
  starters.classList.toggle("hidden", input.value.length > 0);
}
input.addEventListener("input", typed);
starters.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) insertText(b.textContent);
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
