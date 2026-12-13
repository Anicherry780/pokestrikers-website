import { utcDay, nowIso } from "./_utils.js";
import { decideReferral, MAX_REFERRAL_CREDITS } from "./_phase2.js";

// Called after a user's claim succeeds. If that user was referred and this is
// their first claim, both sides may earn one bonus claim. The rules themselves
// live in _phase2.js (decideReferral); this only reads and writes the database.
//
// Returns the verdict, or null when there was nothing to settle.
export async function settleReferral(env, user) {
  const ref = await env.DB.prepare(
    "SELECT * FROM referrals WHERE referee_id = ? AND status = 'pending'"
  ).bind(user.id).first();
  if (!ref) return null;

  const referrer = await env.DB.prepare(
    "SELECT id, ip_address, is_banned FROM users WHERE id = ?"
  ).bind(ref.referrer_id).first();

  const startOfDay = `${utcDay()}T00:00:00.000Z`;
  const today = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM referrals WHERE referrer_id = ? AND referrer_rewarded = 1 AND rewarded_at >= ?"
  ).bind(ref.referrer_id, startOfDay).first();

  const verdict = decideReferral({
    referee:  { id: user.id, ip_address: user.ip_address, is_banned: user.is_banned },
    referrer,
    rewardsToday: today ? today.n : 0,
  });

  // Take the row first. Only the request that flips it from 'pending' goes on to
  // pay out, so two simultaneous claims can't reward the same referral twice.
  const taken = await env.DB.prepare(
    `UPDATE referrals
        SET status = ?, rewarded_at = ?, referrer_rewarded = ?, note = ?
      WHERE id = ? AND status = 'pending'`
  ).bind(verdict.reward ? "rewarded" : "rejected", nowIso(), verdict.referrerCredit ? 1 : 0,
         verdict.reason, ref.id).run();
  if (!taken.meta.changes) return null;

  const addCredit = (id) => env.DB.prepare(
    "UPDATE users SET referral_credits = MIN(?, COALESCE(referral_credits, 0) + 1) WHERE id = ?"
  ).bind(MAX_REFERRAL_CREDITS, id).run();

  if (verdict.refereeCredit) await addCredit(user.id);
  if (verdict.referrerCredit) await addCredit(ref.referrer_id);
  return verdict;
}
