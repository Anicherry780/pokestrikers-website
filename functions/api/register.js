import {
  json, err, hashPassword, signToken, nowIso, publicUser, ADMIN_USERNAME,
  clientIp, regIpKey, reserveIpSlot, releaseIpSlot,
  MAX_ACCOUNTS_PER_IP, REG_WINDOW_DAYS, DAY_MS,
} from "./_utils.js";
import { screenUsername } from "./_profanity.js";
import { cleanRef } from "./_phase2.js";

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return err("Invalid request body"); }

  const username = String(body.username || "").trim();
  const password = String(body.password || "");

  // 3-20 chars, letters/numbers/underscore only. The character class also rules
  // out spaces and anything exotic.
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username))
    return err("Username must be 3-20 characters, using only letters, numbers and underscores.");
  if (password.length < 6)
    return err("Password must be at least 6 characters.");

  const flagged = screenUsername(username);
  if (flagged === "brand")
    return err("That username is reserved. Please choose a different username.", 409);
  if (flagged)
    return err("This username is not allowed. Please choose a different username.", 400);

  // COLLATE NOCASE: without it SQLite treats "Bob" and "bob" as different names,
  // which let anyone register a case-variant of an existing account.
  const exists = await env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE")
    .bind(username).first();
  if (exists) return err("That username is already taken.", 409);

  // The admin name is reserved in every casing. Admin is granted by the is_admin
  // column only (see admin/_admin.js) and is never handed out at signup.
  if (username.toLowerCase() === ADMIN_USERNAME)
    return err("That username is reserved.", 409);

  // Rolling window: at most MAX_ACCOUNTS_PER_IP accounts per IP in any
  // REG_WINDOW_DAYS-day span, counted from the accounts actually on file.
  const ip = clientIp(request);
  const limitMsg =
    "Accounts have already been created from your network recently. If one of them is yours, please log in " +
    "with it and leave some codes for the rest of the community. You can claim again when your 24-hour timer " +
    "ends. If you're a different person on the same network, try again in a few days or contact us.";
  if (ip && ip !== "unknown") {
    try {
      const since = new Date(Date.now() - REG_WINDOW_DAYS * DAY_MS).toISOString();
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM users WHERE ip_address = ? AND created_at >= ?"
      ).bind(ip, since).first();
      if (row && row.n >= MAX_ACCOUNTS_PER_IP) return err(limitMsg, 429);
    } catch {
      // ip_address column not migrated yet: skip this check.
    }
  }

  // Race guard: reserved before the insert so simultaneous signups can't overshoot.
  const ipKey = regIpKey(ip);
  if (!(await reserveIpSlot(env, ipKey, MAX_ACCOUNTS_PER_IP)))
    return err(limitMsg, 429);

  try {
    const hash = await hashPassword(password);

    // last_reset_date stays NULL until the user's first claim starts the 24h window.
    // The ip_address column is added by a migration; until that has been run the
    // insert falls back to the original column list rather than failing signup.
    let res;
    try {
      res = await env.DB.prepare(
        `INSERT INTO users (username, password_hash, is_admin, created_at, daily_codes_used, last_reset_date, bonus_unlocked_today, ip_address)
         VALUES (?, ?, 0, ?, 0, NULL, 0, ?)`
      ).bind(username, hash, nowIso(), ip).run();
    } catch {
      res = await env.DB.prepare(
        `INSERT INTO users (username, password_hash, is_admin, created_at, daily_codes_used, last_reset_date, bonus_unlocked_today)
         VALUES (?, ?, 0, ?, 0, NULL, 0)`
      ).bind(username, hash, nowIso()).run();
    }

    const id = res.meta.last_row_id;

    // Remember who invited this account. Nothing is paid out here: the reward is
    // only settled after the new user's first successful claim (see _referral.js).
    // Skipped quietly if the referral table doesn't exist yet or the name is bad.
    const refName = cleanRef(body.ref);
    if (refName) {
      try {
        const referrer = await env.DB.prepare(
          "SELECT id, is_banned FROM users WHERE username = ? COLLATE NOCASE"
        ).bind(refName).first();
        if (referrer && referrer.id !== id && !referrer.is_banned) {
          await env.DB.prepare(
            "INSERT OR IGNORE INTO referrals (referrer_id, referee_id, created_at) VALUES (?, ?, ?)"
          ).bind(referrer.id, id, nowIso()).run();
        }
      } catch { /* phase 2 migration not applied yet */ }
    }

    const token = await signToken(env, id);
    const user = { id, username, is_admin: 0, daily_codes_used: 0, bonus_unlocked_today: 0, last_reset_date: null };
    return json({ token, user: publicUser(user) }, 201);
  } catch (e) {
    await releaseIpSlot(env, ipKey);   // signup failed, don't spend their allowance
    throw e;
  }
}
