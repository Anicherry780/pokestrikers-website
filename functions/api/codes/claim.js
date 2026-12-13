import {
  json, err, getUser, baseAllowance, sweepExpired, nowIso, resetAt, markUsed, utcDay,
  clientIp, claimIpKey, reserveIpSlot, releaseIpSlot, MAX_CLAIMS_PER_IP_PER_DAY,
  CLAIM_WINDOW_MS, DAY_MS,
} from "../_utils.js";
import { nextStreak } from "../_phase2.js";
import { settleReferral } from "../_referral.js";

// GET /api/codes/claim — assign a random available code to the user.
export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err("Not authenticated.", 401);

  await sweepExpired(env);

  const base = baseAllowance(user);                      // 1 free + 1 for the watched video
  const credits = Number(user.referral_credits) || 0;    // banked referral bonus claims
  // The column only exists once migrations/phase2.sql has been run.
  const hasCredits = "referral_credits" in user;
  const hadWindow = !!user.last_reset_date;
  const windowStart = user.last_reset_date || nowIso();

  // Reserve the quota slot up front with a conditional UPDATE. Checking the
  // count and incrementing it separately let two concurrent requests both pass
  // the check and both claim, so a second browser tab bought a free extra code.
  // `changes === 0` means someone else took the last slot first.
  // A claim past the base allowance spends one banked referral credit, in the
  // same statement, so the two can never disagree.
  const reserved = hasCredits
    ? await env.DB.prepare(
        `UPDATE users
            SET daily_codes_used = daily_codes_used + 1,
                last_reset_date  = COALESCE(last_reset_date, ?),
                referral_credits = COALESCE(referral_credits, 0)
                                   - (CASE WHEN daily_codes_used >= ? THEN 1 ELSE 0 END)
          WHERE id = ? AND daily_codes_used < ? + COALESCE(referral_credits, 0)`
      ).bind(windowStart, base, user.id, base).run()
    : await env.DB.prepare(
        `UPDATE users
            SET daily_codes_used = daily_codes_used + 1,
                last_reset_date  = COALESCE(last_reset_date, ?)
          WHERE id = ? AND daily_codes_used < ?`
      ).bind(windowStart, user.id, base).run();

  if (!reserved.meta.changes) {
    const msg = user.bonus_unlocked_today
      ? "You've claimed all your codes for this cycle. Come back when your 24h cooldown ends!"
      : "You've used your free code. Watch the full PokeStrikers video to unlock a 2nd code!";
    return json({ error: msg, reset_at: resetAt(user) }, 429);
  }
  const spentCredit = hasCredits && user.daily_codes_used >= base;

  // Hand the slot back if we can't actually deliver a code (and the referral
  // credit with it, if one was spent). If this claim also started the 24h window,
  // clear that too, otherwise a failed claim would put the user on cooldown
  // having received nothing.
  const ip = clientIp(request);
  const ipKey = claimIpKey(ip);

  const giveBackQuota = async () => {
    const reset  = hadWindow ? "" : ", last_reset_date = NULL";
    const credit = hasCredits
      ? ", referral_credits = COALESCE(referral_credits, 0) + (CASE WHEN daily_codes_used > ? THEN 1 ELSE 0 END)"
      : "";
    const stmt = env.DB.prepare(
      `UPDATE users SET daily_codes_used = daily_codes_used - 1${reset}${credit} WHERE id = ? AND daily_codes_used > 0`
    );
    await (hasCredits ? stmt.bind(base, user.id) : stmt.bind(user.id)).run();
  };

  const releaseSlot = async () => {
    await giveBackQuota();
    await releaseIpSlot(env, ipKey);
  };

  // Per-IP daily cap, on top of the per-account one. The account limit alone was
  // trivially beaten by registering more accounts; this counts codes leaving the
  // vault to one location no matter how many accounts are behind it.
  if (!(await reserveIpSlot(env, ipKey, MAX_CLAIMS_PER_IP_PER_DAY))) {
    await giveBackQuota();
    return json({
      error: "Codes from your network have already been claimed today. Please save some for the rest of the community and try again tomorrow!",
      reset_at: resetAt(user),
    }, 429);
  }

  // Optional pack filter (?pack=...). Empty/"Random Pack" means any pack.
  const url = new URL(request.url);
  const pack = (url.searchParams.get("pack") || "").trim();

  let code;
  if (pack && pack !== "Random Pack") {
    code = await env.DB.prepare(
      "SELECT * FROM codes WHERE status = 'available' AND pack_name = ? ORDER BY RANDOM() LIMIT 1"
    ).bind(pack).first();
    if (!code) {
      await releaseSlot();
      return err(`No codes available for "${pack}" right now. Try another set!`, 404);
    }
  } else {
    code = await env.DB.prepare(
      "SELECT * FROM codes WHERE status = 'available' ORDER BY RANDOM() LIMIT 1"
    ).first();
    if (!code) {
      await releaseSlot();
      return err("No codes are available right now. Check back soon, or upload one yourself!", 404);
    }
  }

  const now = Date.now();
  const claimedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + CLAIM_WINDOW_MS).toISOString();

  // Atomic claim: only succeeds if still available (guards against double-claim races).
  const upd = await env.DB.prepare(
    "UPDATE codes SET status = 'claimed', claimed_by = ?, claimed_at = ?, expires_at = ? WHERE id = ? AND status = 'available'"
  ).bind(user.id, claimedAt, expiresAt, code.id).run();

  if (!upd.meta.changes) {
    // Someone grabbed it first; hand the slot back and ask the client to retry.
    await releaseSlot();
    return err("That code was just taken. Please try again.", 409);
  }

  // Burned the moment it is handed out, so it can never be re-uploaded.
  await markUsed(env, code.code);

  // The quota was already incremented by the reservation above.
  const reset_at = new Date(new Date(windowStart).getTime() + DAY_MS).toISOString();

  // Streak and referral bookkeeping must never cost anyone a code they were just
  // handed, so a failure here is swallowed.
  let streak = 0, best = 0, referralBonus = false;
  if (hasCredits) {
    try {
      const s = nextStreak(
        { lastDay: user.last_claim_day, streak: user.streak_count, best: user.best_streak }, utcDay());
      streak = s.streak; best = s.best;
      await env.DB.prepare(
        "UPDATE users SET streak_count = ?, best_streak = ?, last_claim_day = ? WHERE id = ?"
      ).bind(s.streak, s.best, s.lastDay, user.id).run();
    } catch {}
    try {
      const verdict = await settleReferral(env, user);
      referralBonus = !!(verdict && verdict.refereeCredit);
    } catch {}
  }

  const creditsNow = credits - (spentCredit ? 1 : 0) + (referralBonus ? 1 : 0);
  const used = user.daily_codes_used + 1;

  return json({
    code: code.code,
    pack_name: code.pack_name || "Random Pack",
    expires_at: expiresAt,
    window_ms: CLAIM_WINDOW_MS,
    daily_codes_used: used,
    allowance: Math.max(base + creditsNow, used),
    reset_at,
    streak,
    best_streak: best,
    referral_bonus: referralBonus,
  });
}
