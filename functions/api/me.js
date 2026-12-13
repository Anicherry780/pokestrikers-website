import { json, err, getUser, publicUser, dailyAllowance, sweepExpired, utcDay } from "./_utils.js";
import { effectiveStreak, streakBadge, MAX_REFERRAL_CREDITS, REFERRAL_DAILY_REWARD_CAP } from "./_phase2.js";

// GET /api/me — current user state + available-code count (used by dashboard).
export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return err("Not authenticated.", 401);

  await sweepExpired(env);
  const avail = await env.DB.prepare("SELECT COUNT(*) AS n FROM codes WHERE status = 'available'").first();

  // Referral and streak fields exist once migrations/phase2.sql has been run.
  const streak = effectiveStreak(
    { lastDay: user.last_claim_day, streak: user.streak_count }, utcDay());
  let invited = 0;
  try {
    const r = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM referrals WHERE referrer_id = ? AND referrer_rewarded = 1"
    ).bind(user.id).first();
    invited = r ? r.n : 0;
  } catch {}

  return json({
    user: publicUser(user),
    allowance: dailyAllowance(user),
    available_codes: avail.n,
    streak: { current: streak, best: Number(user.best_streak) || 0, badge: streakBadge(streak) },
    referral: {
      enabled: "referral_credits" in user,   // false until migrations/phase2.sql has been run
      credits: Number(user.referral_credits) || 0,
      max_credits: MAX_REFERRAL_CREDITS,
      friends_rewarded: invited,
      daily_cap: REFERRAL_DAILY_REWARD_CAP,
    },
  });
}
