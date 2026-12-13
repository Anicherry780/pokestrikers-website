import test from "node:test";
import assert from "node:assert/strict";
import { prevDay, nextStreak, effectiveStreak, streakBadge } from "../functions/api/_phase2.js";

test("prevDay crosses month and year boundaries", () => {
  assert.equal(prevDay("2026-12-13"), "2026-12-12");
  assert.equal(prevDay("2026-03-01"), "2026-02-28");
  assert.equal(prevDay("2027-01-01"), "2026-12-31");
  assert.equal(prevDay("2028-03-01"), "2028-02-29"); // leap year
});

test("first ever claim starts a streak of 1", () => {
  const s = nextStreak({ lastDay: null, streak: 0, best: 0 }, "2026-12-13");
  assert.deepEqual(s, { streak: 1, best: 1, lastDay: "2026-12-13" });
});

test("claiming on consecutive days extends the streak", () => {
  const s = nextStreak({ lastDay: "2026-12-12", streak: 4, best: 4 }, "2026-12-13");
  assert.equal(s.streak, 5);
  assert.equal(s.best, 5);
});

test("a second claim on the same day does not extend the streak", () => {
  const s = nextStreak({ lastDay: "2026-12-13", streak: 4, best: 6 }, "2026-12-13");
  assert.equal(s.streak, 4);
  assert.equal(s.best, 6);
});

test("missing a day resets to 1 but keeps the best", () => {
  const s = nextStreak({ lastDay: "2026-12-10", streak: 9, best: 9 }, "2026-12-13");
  assert.equal(s.streak, 1);
  assert.equal(s.best, 9);
});

test("a same-day claim with a zero stored streak still counts as 1", () => {
  assert.equal(nextStreak({ lastDay: "2026-12-13", streak: 0, best: 0 }, "2026-12-13").streak, 1);
});

test("the streak across a month boundary continues", () => {
  const s = nextStreak({ lastDay: "2026-11-30", streak: 2, best: 2 }, "2026-12-01");
  assert.equal(s.streak, 3);
});

test("effectiveStreak shows the streak while it is still alive", () => {
  assert.equal(effectiveStreak({ lastDay: "2026-12-13", streak: 5 }, "2026-12-13"), 5);
  assert.equal(effectiveStreak({ lastDay: "2026-12-12", streak: 5 }, "2026-12-13"), 5);
});

test("effectiveStreak drops to 0 once a full day was missed", () => {
  assert.equal(effectiveStreak({ lastDay: "2026-12-11", streak: 5 }, "2026-12-13"), 0);
  assert.equal(effectiveStreak({ lastDay: null, streak: 5 }, "2026-12-13"), 0);
});

test("badges unlock at 3, 7 and 30 days", () => {
  assert.equal(streakBadge(0), null);
  assert.equal(streakBadge(2), null);
  assert.equal(streakBadge(3).days, 3);
  assert.equal(streakBadge(6).days, 3);
  assert.equal(streakBadge(7).days, 7);
  assert.equal(streakBadge(29).days, 7);
  assert.equal(streakBadge(30).days, 30);
  assert.equal(streakBadge(400).days, 30);
});
