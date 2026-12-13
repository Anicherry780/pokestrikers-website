import test from "node:test";
import assert from "node:assert/strict";
import {
  decideReferral, cleanRef, REFERRAL_DAILY_REWARD_CAP, MAX_REFERRAL_CREDITS,
} from "../functions/api/_phase2.js";

const referee  = { id: 10, ip_address: "203.0.113.5", is_banned: 0 };
const referrer = { id: 2,  ip_address: "198.51.100.7", is_banned: 0 };

test("a normal referral rewards both sides", () => {
  const v = decideReferral({ referee, referrer, rewardsToday: 0 });
  assert.equal(v.reward, true);
  assert.equal(v.refereeCredit, true);
  assert.equal(v.referrerCredit, true);
});

test("no referrer found means no reward at all", () => {
  const v = decideReferral({ referee, referrer: null, rewardsToday: 0 });
  assert.equal(v.reward, false);
  assert.equal(v.refereeCredit, false);
  assert.equal(v.referrerCredit, false);
  assert.equal(v.reason, "referrer_missing");
});

test("self-referral is rejected", () => {
  const v = decideReferral({ referee, referrer: { ...referrer, id: referee.id }, rewardsToday: 0 });
  assert.equal(v.reward, false);
  assert.equal(v.reason, "self_referral");
});

test("same network (likely the same person) is rejected for both", () => {
  const v = decideReferral({
    referee, referrer: { ...referrer, ip_address: referee.ip_address }, rewardsToday: 0,
  });
  assert.equal(v.reward, false);
  assert.equal(v.referrerCredit, false);
  assert.equal(v.reason, "same_network");
});

test("an unknown IP on either side is not treated as a match", () => {
  assert.equal(decideReferral({ referee, referrer: { ...referrer, ip_address: "" }, rewardsToday: 0 }).reward, true);
  assert.equal(decideReferral({ referee: { ...referee, ip_address: "" }, referrer, rewardsToday: 0 }).reward, true);
  assert.equal(
    decideReferral({ referee: { ...referee, ip_address: "" }, referrer: { ...referrer, ip_address: "" }, rewardsToday: 0 }).reward,
    true);
});

test("a banned referrer earns nobody anything", () => {
  const v = decideReferral({ referee, referrer: { ...referrer, is_banned: 1 }, rewardsToday: 0 });
  assert.equal(v.reward, false);
  assert.equal(v.reason, "referrer_banned");
});

test("the referrer's daily cap withholds their reward but not the new user's", () => {
  const atCap = decideReferral({ referee, referrer, rewardsToday: REFERRAL_DAILY_REWARD_CAP });
  assert.equal(atCap.reward, true);
  assert.equal(atCap.refereeCredit, true);
  assert.equal(atCap.referrerCredit, false);

  const justUnder = decideReferral({ referee, referrer, rewardsToday: REFERRAL_DAILY_REWARD_CAP - 1 });
  assert.equal(justUnder.referrerCredit, true);
});

test("limits are the documented values", () => {
  assert.equal(REFERRAL_DAILY_REWARD_CAP, 3);
  assert.equal(MAX_REFERRAL_CREDITS, 5);
});

test("cleanRef only accepts valid usernames", () => {
  assert.equal(cleanRef("Ash_Ketchum"), "Ash_Ketchum");
  assert.equal(cleanRef("  misty  "), "misty");
  assert.equal(cleanRef("ab"), "");                       // too short
  assert.equal(cleanRef("a".repeat(21)), "");             // too long
  assert.equal(cleanRef("bad name"), "");
  assert.equal(cleanRef("x'; DROP TABLE users;--"), "");
  assert.equal(cleanRef("<script>"), "");
  assert.equal(cleanRef(undefined), "");
  assert.equal(cleanRef(null), "");
});
