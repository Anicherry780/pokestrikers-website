// Dashboard logic: claim flow + 24h cooldown, plus watch-to-unlock bonus video.
if (PS.requireAuth()) {
  PS.mountHeader("dashboard");

  const alertEl   = document.getElementById("alert");
  const remEl     = document.getElementById("remaining-today");
  const availEl   = document.getElementById("available");
  const claimBtn  = document.getElementById("claim-btn");
  const claimHelp = document.getElementById("claim-help");

  const reveal     = document.getElementById("reveal");
  const revealCode = document.getElementById("reveal-code");
  const revealPack = document.getElementById("reveal-pack");
  const copyBtn    = document.getElementById("copy-btn");
  const timerFill  = document.getElementById("timer-fill");
  const timerText  = document.getElementById("timer-text");

  const cooldownWrap  = document.getElementById("cooldown-wrap");
  const cooldownTimer = document.getElementById("cooldown-timer");
  const packPick      = document.getElementById("pack-pick");

  const bonusActive  = document.getElementById("bonus-active");
  const bonusDone    = document.getElementById("bonus-done");
  const bonusHelp    = document.getElementById("bonus-help");
  const bonusStatus  = document.getElementById("bonus-watch-status");

  let allowance = 1, used = 0, cooldownEndIso = null, bonusUnlocked = false;
  let claimInterval = null, cooldownInterval = null;

  /* ================= state painting ================= */
  function paintCounts() {
    remEl.textContent = Math.max(0, allowance - used);
  }

  async function refresh() {
    try {
      const data = await PS.api("/api/me");
      PS.setAuth(PS.getToken(), data.user);   // keep cached user fresh
      allowance = data.allowance;
      used = data.user.daily_codes_used;
      bonusUnlocked = !!data.user.bonus_unlocked_today;
      cooldownEndIso = data.user.reset_at;
      availEl.textContent = data.available_codes;
      paintCounts();
      paintClaim();
      paintBonus(data.user);
      paintStreak(data.streak);
      paintInvite(data.referral);
      loadPacks();
    } catch (e) {
      PS.alert(alertEl, "error", e.message);
    }
  }

  function paintStreak(s) {
    const el = document.getElementById("streak-line");
    if (!s) return;
    el.classList.remove("hidden");
    if (!s.current) {
      el.textContent = "Claim a code today to start your daily streak.";
      return;
    }
    const badge = s.badge ? `${s.badge.icon} ${s.badge.name}. ` : "";
    el.textContent = `🔥 ${s.current}-day streak. ${badge}Best: ${s.best}. Claim once a day to keep it going.`;
  }

  let inviteWired = false;
  function paintInvite(r) {
    const me = PS.getUser();
    if (!me || !me.username || !r || !r.enabled) return;
    document.getElementById("invite-card").classList.remove("hidden");
    const link = PS.shareUrl("invite", "referral");
    const input = document.getElementById("invite-link");
    input.value = link;
    if (!inviteWired) {
      inviteWired = true;
      PS.mountShare(document.getElementById("invite-share"), "referral",
        "Join me on PokeStrikers for free Pokémon TCG Live promo codes. We can both earn a bonus claim:");
      const copy = document.getElementById("invite-copy");
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(input.value); copy.textContent = "Copied!"; }
        catch { input.select(); copy.textContent = "Press Ctrl+C"; }
        PS.track("share", { platform: "invite_copy", campaign: "referral" });
        setTimeout(() => { copy.textContent = "Copy link"; }, 2000);
      });
    }
    if (r) {
      document.getElementById("invite-stats").textContent =
        `Friends rewarded so far: ${r.friends_rewarded}. Bonus claims banked: ${r.credits} of ${r.max_credits}.`;
    }
  }

  // Populate the set picker with sets that currently have codes, grouped by
  // series (Mega Evolution, Scarlet & Violet, …) so a long list stays scannable.
  let adminSets = [];
  async function loadPacks() {
    try {
      const [{ packs }, setsRes] = await Promise.all([
        PS.api("/api/packs"),
        PS.api("/api/sets").catch(() => ({ sets: [] })),
      ]);
      adminSets = setsRes.sets || [];

      const prev = packPick.value;
      const opts = ['<option value="">Any available set</option>'];

      for (const group of groupBySeries(packs, adminSets)) {
        const total = group.items.reduce((n, p) => n + p.count, 0);
        opts.push(`<optgroup label="${escAttr(group.series)} (${total} code${total === 1 ? "" : "s"})">`);
        for (const p of group.items) {
          opts.push(`<option value="${escAttr(p.pack_name)}">${escHtml(p.pack_name)} (${p.count})</option>`);
        }
        opts.push("</optgroup>");
      }

      packPick.innerHTML = opts.join("");
      if ([...packPick.options].some((o) => o.value === prev)) packPick.value = prev;
    } catch {}
  }

  function paintClaim() {
    // The 24h timer is tied only to the 1st claim; show it whenever a window is
    // running, independent of whether the bonus code has been taken yet.
    if (cooldownEndIso) startCooldownCountdown(); else stopCooldownCountdown();

    if (used < allowance) {
      claimBtn.disabled = false;
      claimBtn.textContent = "🎴 Claim a code";
      claimHelp.textContent = used === 0
        ? "Pick the set you want, then claim. You'll have 5 minutes to copy it!"
        : "Your bonus claim is ready. Pick a set and claim it!";
    } else {
      claimBtn.disabled = true;
      if (used >= 2) {
        claimBtn.textContent = "Both codes claimed";
        claimHelp.textContent = "You've taken both codes this cycle. They refresh when the timer below ends.";
      } else {
        claimBtn.textContent = "Free code claimed";
        claimHelp.textContent = "Watch the full video below to unlock your 2nd code (any time before the reset).";
      }
    }
  }

  /* ================= 24h cooldown countdown ================= */
  function startCooldownCountdown() {
    stopCooldownCountdown();
    if (!cooldownEndIso) { cooldownWrap.classList.add("hidden"); return; }
    const end = new Date(cooldownEndIso).getTime();
    const tick = () => {
      const left = end - Date.now();
      if (left <= 0) {
        stopCooldownCountdown();
        refresh();   // window has reset — reload fresh state
        return;
      }
      cooldownWrap.classList.remove("hidden");
      cooldownTimer.textContent = PS.fmtClock(left);
    };
    tick();
    cooldownInterval = setInterval(tick, 1000);
  }
  function stopCooldownCountdown() {
    if (cooldownInterval) clearInterval(cooldownInterval);
    cooldownInterval = null;
    cooldownWrap.classList.add("hidden");
  }

  /* ================= CLAIM ================= */
  claimBtn.addEventListener("click", async () => {
    PS.clearAlert(alertEl);
    claimBtn.disabled = true; claimBtn.textContent = "Claiming…";
    try {
      const pack = packPick.value;
      const qs = pack ? `?pack=${encodeURIComponent(pack)}` : "";
      const data = await PS.api("/api/codes/claim" + qs);
      used = data.daily_codes_used;
      allowance = data.allowance;
      cooldownEndIso = data.reset_at || cooldownEndIso;
      paintCounts();
      showCode(data);
      if (data.referral_bonus)
        PS.alert(alertEl, "success", "Welcome bonus: joining through an invite earned you an extra claim.");
      refresh();
    } catch (e) {
      PS.alert(alertEl, "error", e.message);
      paintClaim();
    }
  });

  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const escAttr = (s) => escHtml(s);

  let shareMounted = false;
  function showCode(data) {
    PS.track("claim", { set: data.pack_name });
    if (!shareMounted) {
      shareMounted = true;
      PS.mountShare(document.getElementById("share-row"), "claim_share");
    }
    revealCode.textContent = data.code;
    revealPack.textContent = data.pack_name;
    reveal.classList.remove("hidden");
    claimBtn.classList.add("hidden");
    copyBtn.textContent = "📋 Copy code";

    const total = data.window_ms;
    const end = new Date(data.expires_at).getTime();
    if (claimInterval) clearInterval(claimInterval);

    const tick = () => {
      const left = end - Date.now();
      if (left <= 0) {
        clearInterval(claimInterval);
        reveal.classList.add("hidden");
        claimBtn.classList.remove("hidden");
        PS.alert(alertEl, "info", "That code expired. Hope you copied it in time!");
        paintClaim();
        return;
      }
      timerText.textContent = PS.fmtTime(left);
      timerFill.style.width = Math.max(0, (left / total) * 100) + "%";
      timerText.classList.toggle("danger", left < 60000);
    };
    tick();
    claimInterval = setInterval(tick, 250);
  }

  copyBtn.addEventListener("click", async () => {
    const text = revealCode.textContent;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "✅ Copied!";
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); copyBtn.textContent = "✅ Copied!"; }
      catch { copyBtn.textContent = "Copy failed, select manually"; }
      ta.remove();
    }
  });

  /* ================= BONUS: watch the full video to unlock ================= */
  // Channel @PokeStrikers (UCGJnR3Eky-tBz4TPGUs-S-A). Start from a known recent
  // video, upgrade to the newest upload via /api/latest-video. We render a plain
  // iframe (always shows the video) and attach the IFrame API only to detect when
  // the video finishes, so the player is never blank even if the API is slow.
  const FALLBACK_VIDEO = "cgPvGAPyzlA";
  const ytFrame = document.getElementById("yt-frame");
  let ytPlayer = null, currentVideoId = null, unlocking = false, apiLoading = false;

  const srcFor = (id) =>
    `https://www.youtube.com/embed/${id}?enablejsapi=1&rel=0&modestbranding=1&playsinline=1&origin=${encodeURIComponent(location.origin)}`;
  function setSrc(id) { currentVideoId = id; ytFrame.src = srcFor(id); }

  // How much of the video counts as "watched". Matches the server's own
  // allowance so the client doesn't ask before the server will say yes.
  const WATCH_FRACTION = 0.9;
  let watchPoll = null, watchedEnough = false;

  // Poll the play position rather than waiting only for ENDED.
  //
  // ENDED alone was the bug behind "I watched the video and got no code": on
  // mobile the embed frequently hands playback to the YouTube app, and the
  // IFrame API script can fail to load outright. Either way the event never
  // arrives and the viewer sees nothing at all — not even an error. Watching
  // the position works whenever the API is alive, and the server still enforces
  // real elapsed time, so this loosens nothing.
  function startWatchPoll() {
    if (watchPoll) return;
    watchPoll = setInterval(() => {
      if (!ytPlayer || watchedEnough) return;
      let at = 0, total = 0;
      try {
        at = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0;
        total = ytPlayer.getDuration ? ytPlayer.getDuration() : 0;
      } catch { return; }
      if (!total) return;

      if (bonusStatus && !unlocking) {
        bonusStatus.textContent =
          `▶ Watched ${PS.fmtTime(at * 1000)} of ${PS.fmtTime(total * 1000)}. Keep going to unlock your 2nd code.`;
      }
      if (at >= total * WATCH_FRACTION) {
        watchedEnough = true;
        onVideoEnded();
      }
    }, 1000);
  }
  function stopWatchPoll() { if (watchPoll) clearInterval(watchPoll); watchPoll = null; }

  // Load the IFrame API once, then attach a player to the existing iframe for the
  // ENDED event. The video plays regardless of whether this succeeds.
  function attachApi() {
    const build = () => { if (!ytPlayer) ytPlayer = new YT.Player(ytFrame, {
      events: {
        onReady: () => startWatchPoll(),
        onStateChange: (e) => {
          if (!window.YT) return;
          if (e.data === YT.PlayerState.PLAYING) startWatchPoll();
          if (e.data === YT.PlayerState.ENDED) { watchedEnough = true; onVideoEnded(); }
        },
      },
    }); };
    if (window.YT && window.YT.Player) { build(); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (typeof prev === "function") prev(); build(); };
    if (!apiLoading) {
      apiLoading = true;
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }
  }

  let embedSet = false;
  let watchTicket = null;
  function setEmbed() {
    if (embedSet) return;
    embedSet = true;
    setSrc(FALLBACK_VIDEO);                             // show the video immediately
    // The ticket both tells us which video to embed and starts the server-side
    // watch clock, so the unlock can't be granted without the time actually passing.
    PS.api("/api/bonus/ticket")
      .then((d) => {
        watchTicket = d.ticket;
        if (d.videoId && d.videoId !== currentVideoId) setSrc(d.videoId);
      })
      .catch(() => {
        // Ticket unavailable: still show a sensible video, unlock will just fail.
        return fetch("/api/latest-video", { cache: "no-store" })
          .then((r) => r.json())
          .then((d) => { if (d && d.videoId && d.videoId !== currentVideoId) setSrc(d.videoId); })
          .catch(() => {});
      })
      .finally(() => {
        attachApi();                                    // attach end-detection last
        // If the IFrame API never attaches — blocked script, or the embed handed
        // playback to the YouTube app — position polling can't run and the
        // viewer would have no route to the bonus at all. Offer a manual
        // unlock; the server still requires the real watch time to have passed,
        // so this grants nothing early.
        setTimeout(() => {
          if (!ytPlayer) {
            const wrap = document.getElementById("bonus-manual-wrap");
            if (wrap) wrap.classList.remove("hidden");
          }
        }, 20000);
      });
  }

  const manualBtn = document.getElementById("bonus-manual");
  if (manualBtn) {
    manualBtn.addEventListener("click", () => { watchedEnough = true; onVideoEnded(); });
  }

  let unlockRetries = 0;

  async function onVideoEnded() {
    if (unlocking) return;
    unlocking = true;
    if (bonusStatus) bonusStatus.textContent = "Unlocking your bonus code…";
    try {
      await PS.api("/api/bonus/unlock", { method: "POST", body: { ticket: watchTicket } });
      stopWatchPoll();
      bonusActive.classList.add("hidden");
      bonusDone.classList.remove("hidden");
      PS.alert(alertEl, "success", "🎉 Bonus code unlocked! Claim it above.");
      refresh();
    } catch (e) {
      unlocking = false;
      // The server also requires real elapsed time, so a viewer who skipped
      // ahead can reach the end of the video before the clock agrees. Keep
      // trying quietly instead of making them replay the whole thing.
      if (watchedEnough && unlockRetries < 40) {
        unlockRetries++;
        if (bonusStatus) bonusStatus.textContent = `⏳ ${e.message}`;
        setTimeout(onVideoEnded, 15000);
      } else {
        PS.alert(alertEl, "error", e.message);
      }
    }
  }

  function paintBonus(user) {
    if (user && user.bonus_unlocked_today) {
      bonusActive.classList.add("hidden");
      bonusDone.classList.remove("hidden");
      bonusHelp.textContent = "You've unlocked your bonus code for this cycle.";
      if (ytFrame) ytFrame.src = "";   // stop playback once unlocked
      return;
    }
    bonusDone.classList.add("hidden");
    bonusActive.classList.remove("hidden");
    bonusHelp.textContent = "Watch the full PokeStrikers video below to unlock a 2nd code.";
    setEmbed();
  }

  // A code was just shared from the card below: refresh the vault counts.
  document.addEventListener("ps:uploaded", () => refresh());

  /* ================= init ================= */
  // Render bonus + claim immediately from cached state so the page isn't blank
  // while /api/me loads; refresh() then corrects with the authoritative state.
  paintBonus(PS.getUser());
  refresh();
  setInterval(() => {
    PS.api("/api/me").then((d) => { availEl.textContent = d.available_codes; }).catch(() => {});
  }, 30000);
}
