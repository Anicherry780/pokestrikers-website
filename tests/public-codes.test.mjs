import test from "node:test";
import assert from "node:assert/strict";
import { findCodes, findReward, findEnd, findNews, findNewsDay } from "../checker/parse.mjs";

test("finds codes in every style the official account uses", () => {
  assert.deepEqual(findCodes('Redeem the code "DELTAREIGN26" in Pokémon TCG Live'), ["DELTAREIGN26"]);
  assert.deepEqual(findCodes("unlocked\n\n『MAL03CC7PM5H8T』\n\nRedeem"), ["MAL03CC7PM5H8T"]);
  assert.deepEqual(findCodes("Code: SUMMERFREEZE25\n\nRedeem"), ["SUMMERFREEZE25"]);
  assert.deepEqual(findCodes("See the winning deck at pkmn.news/CHAMPBUILD"), []);
});
test("reads the reward", () => {
  assert.equal(findReward('Redeem the code "X" to receive 1,000 Trainer Points and Sleeves! 🎁'), "1,000 Trainer Points and Sleeves");
});
test("reads end dates in every printed style", () => {
  const p = "2026-08-01T00:00:00Z";
  assert.equal(findEnd("redeemable until February 4, 2027, at 9 a.m. PST, or while", "2026-11-06T20:00:00Z"), "2027-02-04T17:00:00.000Z");
  assert.equal(findEnd("redeemable until September 16, 2026, at 10 a.m. PDT", p), "2026-09-16T17:00:00.000Z");
  assert.equal(findEnd("until Monday, August 31, 2026, at 16:00 UTC", p), "2026-08-31T16:00:00.000Z");
  assert.equal(findEnd("until December 31, 2025, at midnight 12:00 a.m. UTC", "2025-07-30T00:00:00Z"), "2025-12-31T00:00:00.000Z");
  assert.equal(findEnd("until Thursday, January 30, 10 a.m. PST", "2025-11-14T00:00:00Z"), "2026-01-30T18:00:00.000Z");
});
test("no stated end date, or a misread one, gives null", () => {
  assert.equal(findEnd("Milestone 3 unlocked! Redeem code in-game", "2026-12-15T00:00:00Z"), null);
  assert.equal(findEnd("until February 4, 2017, at 9 a.m. PST", "2026-12-15T00:00:00Z"), null);
});
test("spots news about upcoming codes and ignores the rest", () => {
  assert.ok(findNews("The associated passcode will be shared to Pokémon TCG Live social accounts!"));
  assert.ok(findNews("Stay tuned for social passcodes, visit the in-game Shop."));
  assert.equal(findNews("Don't forget to redeem currently available passcodes! The following codes expire July 16."), "");
  assert.equal(findNews("The passcode is now disabled while rewards are fixed."), "");
  assert.equal(findNews("Watch the tournament this weekend, coming soon!"), "");
});
test("reads the day named in the news", () => {
  assert.equal(findNewsDay("A new passcode will be shared on January 8!", "2026-12-20T00:00:00Z"), "2027-01-08");
  assert.equal(findNewsDay("The passcode will be shared soon.", "2026-12-20T00:00:00Z"), null);
});
test("spots the December 2026 letter, with the sentence that names the reward", () => {
  const n = findNews("New sleeves are on the way. The details will hop onto our social accounts soon, so keep an eye on Bluesky and X to find and redeem the passcode as you stay up-to-date.");
  assert.match(n, /^New sleeves are on the way\. The details/);
});
