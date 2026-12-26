if (PS.requireAuth()) {
  PS.mountHeader("admin");

  const user = PS.getUser();
  const gate  = document.getElementById("gate");
  const panel = document.getElementById("panel");

  // Cosmetic only — the API enforces this independently via requireAdmin.
  const isAdmin = user && user.is_admin;
  if (!isAdmin) {
    // Non-admins are redirected straight to their dashboard.
    location.href = "dashboard.html";
  } else {
    panel.classList.remove("hidden");
    initAdmin();
  }

  function initAdmin() {
    const alertEl = document.getElementById("alert");

    /* ---------- tabs ---------- */
    document.querySelectorAll(".tab").forEach((t) => {
      t.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((x) => x.classList.remove("active"));
        t.classList.add("active");
        document.querySelector(`.tab-panel[data-panel="${t.dataset.tab}"]`).classList.add("active");
      });
    });

    /* ---------- codes table ---------- */
    const codesBody = document.querySelector("#codes-table tbody");
    const countsPill = document.getElementById("counts-pill");

    async function loadCodes() {
      try {
        const data = await PS.api("/api/admin/codes");
        const c = data.counts || {};
        countsPill.textContent = `${c.available||0} available · ${c.claimed||0} claimed · ${c.expired||0} expired`;
        codesBody.innerHTML = data.codes.map((row) => `
          <tr>
            <td>${row.id}</td>
            <td style="font-family:ui-monospace,monospace;">${esc(row.code)}</td>
            <td>${esc(row.pack_name || "Random Pack")}</td>
            <td><span class="badge ${row.status}">${row.status}</span></td>
            <td>${esc(row.uploader || "")}</td>
            <td>${row.claimer ? esc(row.claimer) : '<span class="muted">None</span>'}</td>
            <td><button class="btn danger small" data-del="${row.id}">Delete</button></td>
          </tr>`).join("") || `<tr><td colspan="7" class="muted">No codes yet.</td></tr>`;

        codesBody.querySelectorAll("[data-del]").forEach((b) => {
          b.addEventListener("click", () => deleteCode(b.dataset.del));
        });
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    async function deleteCode(id) {
      if (!confirm("Delete this code permanently?")) return;
      try {
        await PS.api(`/api/admin/codes/${id}`, { method: "DELETE" });
        loadCodes();
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    document.getElementById("refresh-codes").addEventListener("click", loadCodes);

    /* ---------- public codes ---------- */
    // datetime-local works in the admin's own time zone; the server stores UTC.
    const toLocal = (iso) => {
      if (!iso) return "";
      const d = new Date(iso);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    };
    const publicForm = (c, button) => `
      <div class="pub-item" data-code="${esc(c.code || "")}">
        ${c.code ? `<b class="pub-code">${esc(c.code)}</b>
          <button class="btn ghost small" type="button" data-copy="${esc(c.code)}">Copy</button>
          <a class="btn ghost small" href="https://redeem.tcg.pokemon.com/" target="_blank" rel="noopener">Test it</a>
          ${c.post_url ? `<a class="btn ghost small" href="${esc(c.post_url)}" target="_blank" rel="noopener">Official post</a>` : ""}`
          : `<label>Code</label><input data-f="code" placeholder="DELTAREIGN26" autocomplete="off" style="text-transform:uppercase;" />`}
        ${c.image_url && c.status !== "live" ? `<img src="${esc(c.image_url)}" alt="Official picture for ${esc(c.code)}" loading="lazy" />
          <p class="muted">Check the end date in the small print of the picture.</p>` : ""}
        <label>What you get</label><input data-f="reward" maxlength="160" value="${esc(c.reward || "")}" />
        <label>End date and time</label><input data-f="ends" type="datetime-local" value="${toLocal(c.ends_at)}" />
        <label style="display:flex;gap:10px;align-items:center;cursor:pointer;">
          <input data-f="guess" type="checkbox" style="width:auto;flex:none;"${c.date_guess || c.status === "nodate" ? " checked" : ""} />
          <span>Pokémon did not announce this date. Visitors see "End date not announced", and the code still comes off on the date above.</span>
        </label>
        <div class="spacer"></div>
        <div class="row">
          <button class="btn small" type="button" data-act="approve">${button}</button>
          ${c.code ? `<button class="btn danger small" type="button" data-act="remove">${c.status === "live" ? "Remove from website" : "Ignore"}</button>` : ""}
        </div>
      </div>`;

    const pubPanel = document.querySelector('[data-panel="public"]');
    async function loadPublic() {
      try {
        const d = await PS.api("/api/admin/public-codes");
        const pick = (s) => d.codes.filter((c) => c.status === s);
        const put = (id, list, button, empty) => {
          document.getElementById(id).innerHTML =
            list.map((c) => publicForm(c, button)).join("") || `<p class="muted">${empty}</p>`;
        };
        put("public-waiting", pick("waiting"), "Approve", "Nothing new. Your bell will ring when a code is found.");
        put("public-live", pick("live"), "Save changes", "No public codes on the website.");
        put("public-nodate", pick("nodate"), "Approve", "None.");
        document.getElementById("public-news").innerHTML = (d.news || []).map((n) => `
          <div class="pub-item">
            <b>${n.day ? `Expected ${esc(new Date(n.day + "T12:00:00").toLocaleDateString())}` : "Day not announced yet"}</b>
            <p class="muted">${esc(n.note)}${n.posted_at ? ` (announced ${esc(new Date(n.posted_at).toLocaleDateString())})` : ""}</p>
            ${n.image_url ? `<img src="${esc(n.image_url)}" alt="Official picture about upcoming codes" loading="lazy" />` : ""}
            ${n.post_url ? `<a class="btn ghost small" href="${esc(n.post_url)}" target="_blank" rel="noopener">Official news</a>` : ""}
          </div>`).join("") + ((d.news || []).length
            ? `<p class="muted">A code is expected, so the check runs every day for now.</p>`
            : `<p class="muted">No news of upcoming codes. The check runs every Monday and Thursday.</p>`);
        document.getElementById("public-nodate-n").textContent = pick("nodate").length;
        document.getElementById("public-manual").innerHTML = publicForm({}, "Add to website");
        document.querySelector('.tab[data-tab="public"]').textContent =
          "Public codes" + (pick("waiting").length ? ` (${pick("waiting").length})` : "");
        document.getElementById("public-checked").innerHTML = d.last_checked
          ? `Last checked: ${esc(new Date(d.last_checked).toLocaleString())}` +
            (d.stale ? ` <b style="color:var(--bad);">The automatic check has stopped. It should run every Monday and Thursday.</b>` : "")
          : "The automatic check has not run yet.";
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    pubPanel.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const box = btn.closest(".pub-item");
      const val = (f) => { const i = box.querySelector(`[data-f="${f}"]`); return i ? i.value.trim() : ""; };
      const code = box.dataset.code || val("code").toUpperCase();
      const ends = val("ends");
      if (btn.dataset.act === "remove" && !confirm(`Take ${code} off the list?`)) return;
      PS.clearAlert(alertEl);
      btn.disabled = true;
      try {
        await PS.api("/api/admin/public-codes", { method: "POST", body: {
          action: btn.dataset.act, code, reward: val("reward"),
          ends_at: ends ? new Date(ends).toISOString() : "",
          date_guess: !!(box.querySelector('[data-f="guess"]') || {}).checked,
        } });
        PS.alert(alertEl, "success", btn.dataset.act === "approve"
          ? `${code} is on the website until ${new Date(ends).toLocaleString()}.` : `${code} was taken off the list.`);
        loadPublic();
      } catch (x) { PS.alert(alertEl, "error", x.message); btn.disabled = false; }
    });
    document.getElementById("refresh-public").addEventListener("click", loadPublic);
    loadPublic();
    if (location.hash === "#public") document.querySelector('.tab[data-tab="public"]').click();

    /* ---------- users table ---------- */
    const usersBody = document.querySelector("#users-table tbody");

    // How many accounts share each IP — the giveaway for one person running many.
    function ipCounts(users) {
      const counts = new Map();
      for (const u of users) {
        if (!u.ip_address) continue;
        counts.set(u.ip_address, (counts.get(u.ip_address) || 0) + 1);
      }
      return counts;
    }

    // Clicking an IP narrows the list to that address; the bar above it clears the filter.
    let ipFilter = "";
    let ipLimit = 2, ipWindow = 10;
    const ipBar = document.getElementById("ip-filter");

    function paintIpBar() {
      if (!ipFilter) {
        ipBar.innerHTML = `<span class="muted">Click an IP address to see every account that used it. Limit: ${ipLimit} new accounts per IP every ${ipWindow} days.</span>`;
        return;
      }
      ipBar.innerHTML = `Showing accounts from <b style="font-family:ui-monospace,monospace;">${esc(ipFilter)}</b> ` +
        `<button class="btn ghost small" id="ip-clear">Show all users</button>`;
      document.getElementById("ip-clear").addEventListener("click", () => { ipFilter = ""; loadUsers(); });
    }

    async function loadUsers() {
      try {
        const data = await PS.api("/api/admin/users");
        ipLimit = data.ip_limit || ipLimit;
        ipWindow = data.ip_window_days || ipWindow;
        const shared = ipCounts(data.users);
        const list = ipFilter ? data.users.filter((u) => u.ip_address === ipFilter) : data.users;
        paintIpBar();

        usersBody.innerHTML = list.map((u) => {
          const dupes = u.ip_address ? shared.get(u.ip_address) : 0;
          const ipCell = u.ip_address
            ? `<a href="#" class="link" data-ip="${esc(u.ip_address)}">${esc(u.ip_address)}</a>` +
              (dupes > 1 ? ` <span class="ip-flag${dupes > ipLimit ? " over" : ""}" title="${dupes} accounts have used this IP">×${dupes}</span>` : "")
            : `<span class="muted">Unknown</span>`;

          const actions = u.is_admin
            ? `<span class="muted">protected</span>`
            : `${u.is_banned
                  ? `<button class="btn ghost small" data-unban="${u.id}">Unban</button>`
                  : `<button class="btn danger small" data-ban="${u.id}">Ban</button>`}
               <button class="btn danger small" data-deluser="${u.id}" data-name="${esc(u.username)}">Delete</button>`;

          return `
            <tr class="${u.is_banned ? "row-banned" : ""}">
              <td>${u.id}</td>
              <td>${esc(u.username)}${u.is_banned ? ' <span class="badge expired">banned</span>' : ""}</td>
              <td>${u.is_admin ? "✔" : ""}</td>
              <td style="font-family:ui-monospace,monospace;font-size:.82rem;">${ipCell}</td>
              <td>${(u.created_at||"").slice(0,10)}</td>
              <td>${u.daily_codes_used}</td>
              <td>${u.bonus_unlocked_today ? "✔" : ""}</td>
              <td>${u.uploaded}</td>
              <td>${u.claimed}</td>
              <td style="white-space:nowrap;">${actions}</td>
            </tr>`;
        }).join("") || `<tr><td colspan="10" class="muted">${ipFilter ? "No accounts from that IP." : "No users yet."}</td></tr>`;

        usersBody.querySelectorAll("[data-ip]").forEach((a) =>
          a.addEventListener("click", (e) => { e.preventDefault(); ipFilter = a.dataset.ip; loadUsers(); }));
        usersBody.querySelectorAll("[data-ban]").forEach((b) =>
          b.addEventListener("click", () => setBanned(b.dataset.ban, true)));
        usersBody.querySelectorAll("[data-unban]").forEach((b) =>
          b.addEventListener("click", () => setBanned(b.dataset.unban, false)));
        usersBody.querySelectorAll("[data-deluser]").forEach((b) =>
          b.addEventListener("click", () => deleteUser(b.dataset.deluser, b.dataset.name)));
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    async function setBanned(id, banned) {
      PS.clearAlert(alertEl);
      try {
        const r = await PS.api(`/api/admin/${banned ? "ban" : "unban"}`, {
          method: "POST", body: { id: parseInt(id, 10) },
        });
        PS.alert(alertEl, "success",
          banned ? `Banned ${r.username}. Their sessions are dead immediately.`
                 : `Unbanned ${r.username}.`);
        loadUsers();
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    async function deleteUser(id, name) {
      if (!confirm(`Permanently delete "${name}"?\n\nTheir account, chat messages, follows and notifications go. Codes they uploaded stay in the vault for other trainers.`)) return;
      PS.clearAlert(alertEl);
      try {
        const r = await PS.api("/api/admin/users", { method: "DELETE", body: { id: parseInt(id, 10) } });
        PS.alert(alertEl, "success", `Deleted ${r.username}.`);
        loadUsers();
        loadCodes();
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    }

    document.getElementById("refresh-users").addEventListener("click", loadUsers);

    /* ---------- single add ---------- */
    // Same set picker as the member upload card: starts on "Select pack…" so a
    // set is always chosen on purpose.
    const singlePack   = document.getElementById("single-pack");
    const singleCustom = document.getElementById("single-custom-pack");
    const singleWrap   = document.getElementById("single-custom-wrap");

    function buildSinglePacks(custom) {
      const extras = custom || [];
      const seen = new Set();
      const names = [...extras.map((e) => e.name), ...POKE_PACKS].filter((p) => {
        const k = String(p).toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const prev = singlePack.value;
      const opts = ['<option value="" selected>Select pack…</option>',
                    '<option value="Random Pack">Random Pack (unknown set)</option>'];
      for (const group of groupBySeries(names, extras)) {
        opts.push(`<optgroup label="${esc(group.series)}">`);
        for (const p of group.items) opts.push(`<option value="${esc(p)}">${esc(p)}</option>`);
        opts.push("</optgroup>");
      }
      opts.push('<option value="__other__">Other (type my own)…</option>');
      singlePack.innerHTML = opts.join("");
      if ([...singlePack.options].some((o) => o.value === prev)) singlePack.value = prev;
    }
    buildSinglePacks([]);
    PS.api("/api/sets").then((d) => buildSinglePacks(d.sets)).catch(() => {});
    singlePack.addEventListener("change", () => {
      singleWrap.classList.toggle("hidden", singlePack.value !== "__other__");
    });

    document.getElementById("single-add").addEventListener("click", async () => {
      const code = document.getElementById("single-code").value.trim().toUpperCase();
      const pack = singlePack.value === "__other__" ? singleCustom.value.trim() : singlePack.value;
      PS.clearAlert(alertEl);
      if (!pack) {
        PS.alert(alertEl, "error", singlePack.value === "__other__" ? "Please type the pack name." : "Please select a pack first.");
        return;
      }
      try {
        await PS.api("/api/codes/upload", { method: "POST", body: { code, pack_name: pack } });
        PS.alert(alertEl, "success", `Added ${code} (${pack}).`);
        document.getElementById("single-code").value = "";
        singlePack.value = "";
        singleCustom.value = "";
        singleWrap.classList.add("hidden");
        loadCodes();
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    });

    /* ---------- bulk add ---------- */
    document.getElementById("bulk-add").addEventListener("click", async () => {
      const text = document.getElementById("bulk-text").value;
      if (!text.trim()) return;
      PS.clearAlert(alertEl);
      try {
        const data = await PS.api("/api/admin/codes", { method: "POST", body: { text } });
        const skipped = data.skipped.length ? ` (${data.skipped.length} skipped)` : "";
        PS.alert(alertEl, "success", `Added ${data.added} code(s)${skipped}.`);
        document.getElementById("bulk-text").value = "";
        loadCodes();
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    });

    /* ---------- bonus video ---------- */
    const bonusInput   = document.getElementById("bonus-video");
    const bonusCurrent = document.getElementById("bonus-current");
    const previewWrap  = document.getElementById("bonus-preview-wrap");
    const preview      = document.getElementById("bonus-preview");

    function showBonus(id, updatedAt) {
      if (id) {
        bonusCurrent.innerHTML = `Currently pinned: <b>${esc(id)}</b>` +
          (updatedAt ? ` <span class="muted">(set ${esc(new Date(updatedAt).toLocaleString())})</span>` : "");
        preview.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`;
        previewWrap.classList.remove("hidden");
      } else {
        bonusCurrent.textContent = "Nothing pinned. The newest non-live video from the channel is used.";
        preview.src = "";
        previewWrap.classList.add("hidden");
      }
    }

    async function loadBonus() {
      try {
        const d = await PS.api("/api/admin/settings");
        bonusInput.value = d.bonus_video_id || "";
        showBonus(d.bonus_video_id, d.updated_at);
      } catch (e) {
        bonusCurrent.textContent = "Couldn't load the current setting.";
        PS.alert(alertEl, "error", e.message);
      }
    }

    document.getElementById("bonus-save").addEventListener("click", async () => {
      PS.clearAlert(alertEl);
      try {
        const d = await PS.api("/api/admin/settings", {
          method: "POST",
          body: { bonus_video_id: bonusInput.value },
        });
        showBonus(d.bonus_video_id, new Date().toISOString());
        bonusInput.value = d.bonus_video_id || "";
        PS.alert(alertEl, "success", d.bonus_video_id
          ? `Bonus video pinned to ${d.bonus_video_id}.`
          : "Cleared. The newest non-live video will be used.");
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    });

    document.getElementById("bonus-clear").addEventListener("click", async () => {
      PS.clearAlert(alertEl);
      try {
        await PS.api("/api/admin/settings", { method: "POST", body: { bonus_video_id: "" } });
        bonusInput.value = "";
        showBonus(null);
        PS.alert(alertEl, "success", "Cleared. The newest non-live video will be used.");
      } catch (e) { PS.alert(alertEl, "error", e.message); }
    });

    loadBonus();

    /* ---------- auto-format the single-code input ---------- */
    PS.attachCodeFormatter(document.getElementById("single-code"));

    /* ---------- camera scanner ---------- */
    PS.attachScanner({
      startBtn:    document.getElementById("scan-start"),
      stopBtn:     document.getElementById("scan-stop"),
      video:       document.getElementById("scanner-video"),
      status:      document.getElementById("scan-status"),
      targetInput: document.getElementById("single-code"),
      alertEl,
    });

    // Housekeeping: drop expired codes older than 24h, then show the fresh list.
    PS.api("/api/admin/cleanup")
      .then((r) => { if (r.deleted) PS.alert(alertEl, "info", `Cleaned up ${r.deleted} expired code(s).`); })
      .catch(() => {})
      .finally(() => { loadCodes(); loadUsers(); });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  }
}
