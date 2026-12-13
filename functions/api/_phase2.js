// Pure rules for referrals and streaks. No database access here, so they can be
// unit-tested directly (see tests/). The endpoints do the reading and writing.

export const REFERRAL_DAILY_REWARD_CAP = 3;   // referrer rewards one person can earn per UTC day
export const MAX_REFERRAL_CREDITS = 5;        // most bonus claims a user can have banked

export const STREAK_BADGES = [
  { days: 30, name: "30-day streak", icon: "🏆" },
  { days: 7,  name: "7-day streak",  icon: "🔥" },
  { days: 3,  name: "3-day streak",  icon: "⭐" },
];

// "2026-12-13" -> "2026-12-12"
export function prevDay(isoDay) {
  const d = new Date(isoDay + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// State after a successful claim on `today` (a UTC "YYYY-MM-DD" string).
// Claiming twice in one day does not extend the streak.
export function nextStreak({ lastDay, streak, best }, today) {
  const cur = Number(streak) || 0;
  let n;
  if (lastDay === today) n = cur || 1;
  else if (lastDay && lastDay === prevDay(today)) n = cur + 1;
  else n = 1;
  return { streak: n, best: Math.max(Number(best) || 0, n), lastDay: today };
}

// What to show right now: a streak that was not continued yesterday or today is over.
export function effectiveStreak({ lastDay, streak }, today) {
  if (!lastDay) return 0;
  return lastDay === today || lastDay === prevDay(today) ? Number(streak) || 0 : 0;
}

export function streakBadge(n) {
  return STREAK_BADGES.find((b) => n >= b.days) || null;
}

// Decide what a new account's first claim earns.
//   referee / referrer: { id, ip_address, is_banned }  (referrer may be null)
//   rewardsToday: how many referrer rewards that referrer already earned today (UTC)
// Returns { reward, refereeCredit, referrerCredit, reason }.
export function decideReferral({ referee, referrer, rewardsToday }) {
  const no = (reason) => ({ reward: false, refereeCredit: false, referrerCredit: false, reason });

  if (!referrer) return no("referrer_missing");
  if (referrer.is_banned) return no("referrer_banned");
  if (referrer.id === referee.id) return no("self_referral");
  if (referrer.ip_address && referee.ip_address && referrer.ip_address === referee.ip_address)
    return no("same_network");

  return {
    reward: true,
    refereeCredit: true,
    // The new user is never penalised for the referrer hitting a limit.
    referrerCredit: (Number(rewardsToday) || 0) < REFERRAL_DAILY_REWARD_CAP,
    reason: "ok",
  };
}

// Usernames only: letters, numbers, underscore, 3-20 chars (same rule as signup).
export function cleanRef(raw) {
  const s = String(raw || "").trim();
  return /^[A-Za-z0-9_]{3,20}$/.test(s) ? s : "";
}
