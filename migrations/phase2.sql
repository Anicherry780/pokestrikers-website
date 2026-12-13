-- Phase 2: referrals, daily streak, contributor leaderboard.
-- Additive only: new columns have defaults, nothing existing is changed or removed.
-- Run ONCE per database (ALTER TABLE ADD COLUMN is not repeatable):
--   npx wrangler d1 execute pokestrikers-db --local  --file=./migrations/phase2.sql
--   npx wrangler d1 execute pokestrikers-db --remote --file=./migrations/phase2.sql

ALTER TABLE users ADD COLUMN referral_credits INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN streak_count INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN best_streak INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN last_claim_day TEXT;
ALTER TABLE users ADD COLUMN donated_count INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN hide_from_leaderboard INTEGER DEFAULT 0;

CREATE TABLE IF NOT EXISTS referrals (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_id      INTEGER NOT NULL,
  referee_id       INTEGER NOT NULL UNIQUE,   -- one referral per new account
  created_at       TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending',  -- pending | rewarded | rejected
  referrer_rewarded INTEGER NOT NULL DEFAULT 0,
  rewarded_at      TEXT,
  note             TEXT
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id, rewarded_at);

-- Uploads that still exist today count toward the leaderboard from day one.
-- (Claimed codes get cleaned up later, so a running counter is kept from now on.)
UPDATE users SET donated_count = (SELECT COUNT(*) FROM codes WHERE codes.uploaded_by = users.id);
