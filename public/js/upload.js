// "Share a code" card on the dashboard (this used to be its own Upload page).
// Runs after dashboard.js, which has already required a login.
if (PS.isLoggedIn() && document.getElementById("upload-card")) {
  const card       = document.getElementById("upload-card");
  const toggle     = document.getElementById("upload-toggle");
  const body       = document.getElementById("upload-body");
  const alertEl    = document.getElementById("up-alert");
  const form       = document.getElementById("up-form");
  const codeInput  = document.getElementById("up-code");
  const packSelect = document.getElementById("up-pack");
  const customWrap = document.getElementById("up-custom-wrap");
  const customPack = document.getElementById("up-custom-pack");
  const btn        = document.getElementById("up-submit");
  const scanStart  = document.getElementById("scan-start");
  const scanStop   = document.getElementById("scan-stop");

  /* ---------- open / close ---------- */
  function setOpen(open, scroll) {
    body.classList.toggle("hidden", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Close" : "Add a code";
    if (!open && !scanStop.classList.contains("hidden")) scanStop.click();   // switch the camera off
    if (open && scroll) card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  toggle.addEventListener("click", () => setOpen(body.classList.contains("hidden"), false));

  // Old links point at /dashboard#upload.
  const openFromHash = () => { if (location.hash === "#upload") setOpen(true, true); };
  openFromHash();
  window.addEventListener("hashchange", openFromHash);
  // The menu link "Share a code" while already on the dashboard: open the card directly.
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href$="#upload"]');
    if (!a || !/dashboard/.test(location.pathname)) return;
    e.preventDefault();
    history.replaceState(null, "", "#upload");
    setOpen(true, true);
  });

  /* ---------- set picker, grouped by series, with admin-added sets folded in ---------- */
  function buildOptions(custom) {
    const extras = custom || [];
    const seen = new Set();
    const names = [...extras.map((e) => e.name), ...POKE_PACKS].filter((p) => {
      const k = String(p).toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const prev = packSelect.value;
    // "Select pack" is the default so people choose a set on purpose; "Random Pack" stays available.
    const opts = ['<option value="" selected>Select pack…</option>',
                  '<option value="Random Pack">Random Pack (I don'+"'"+'t know the set)</option>'];
    for (const group of groupBySeries(names, extras)) {
      opts.push(`<optgroup label="${PS.esc(group.series)}">`);
      for (const p of group.items) opts.push(`<option value="${PS.esc(p)}">${PS.esc(p)}</option>`);
      opts.push("</optgroup>");
    }
    opts.push('<option value="__other__">Other (type my own)…</option>');
    packSelect.innerHTML = opts.join("");
    if ([...packSelect.options].some((o) => o.value === prev)) packSelect.value = prev;
  }

  buildOptions([]);                                   // render immediately
  PS.api("/api/sets")                                 // then fold in added sets
    .then((d) => buildOptions(d.sets))
    .catch(() => {});

  // auto-insert dashes as the user types
  PS.attachCodeFormatter(codeInput);

  // camera scanner fills the code field. The OCR library is big, so it is only
  // fetched the first time someone actually starts the camera.
  PS.attachScanner({
    startBtn:    scanStart,
    stopBtn:     scanStop,
    video:       document.getElementById("scanner-video"),
    status:      document.getElementById("scan-status"),
    targetInput: codeInput,
    alertEl,
  });
  scanStart.addEventListener("click", () => {
    if (window.Tesseract || document.getElementById("ps-tesseract")) return;
    const s = document.createElement("script");
    s.id = "ps-tesseract";
    s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    document.head.appendChild(s);
  });

  packSelect.addEventListener("change", () => {
    customWrap.classList.toggle("hidden", packSelect.value !== "__other__");
  });

  function resolvePack() {
    if (packSelect.value === "__other__") return customPack.value.trim();
    return packSelect.value; // "" means nothing chosen yet
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    PS.clearAlert(alertEl);
    const code = codeInput.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{3}-[A-Z0-9]{4}-[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(code)) {
      PS.alert(alertEl, "error", "Code must be in the format XXX-XXXX-XXX-XXX.");
      return;
    }
    const pack = resolvePack();
    if (!pack) {
      PS.alert(alertEl, "error", packSelect.value === "__other__"
        ? "Please type the pack name."
        : "Please select a pack first.");
      return;
    }
    btn.disabled = true; btn.textContent = "Uploading…";
    try {
      const data = await PS.api("/api/codes/upload", {
        method: "POST",
        body: { code, pack_name: pack },
      });
      PS.alert(alertEl, "success", `✅ Uploaded! "${data.code}" (${data.pack_name}) is now in the vault. Thank you!`);
      form.reset();
      customWrap.classList.add("hidden");
      document.dispatchEvent(new Event("ps:uploaded"));   // let the dashboard refresh its counts
    } catch (err) {
      PS.alert(alertEl, "error", err.message);
    } finally {
      btn.disabled = false; btn.textContent = "Upload code";
    }
  });
}
