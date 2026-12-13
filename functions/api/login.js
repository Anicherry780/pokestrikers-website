import {
  json, err, verifyPassword, signToken, publicUser, applyWindowReset,
  loginLockout, recordLoginFailure, clearLoginFailures, clientIp,
} from "./_utils.js";

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return err("Invalid request body"); }

  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) return err("Username and password are required.");

  // Throttle before doing any password work, so a locked account is also cheap
  // to reject and can't be used to burn CPU.
  const locked = await loginLockout(env, username);
  if (locked) {
    const mins = Math.max(1, Math.ceil(locked / 60000));
    return err(`Too many failed attempts. Try again in about ${mins} minute${mins === 1 ? "" : "s"}.`, 429);
  }

  // NOCASE so "pokestrikers" logs into the "PokeStrikers" account. Safe because
  // registration forbids case-variants, so this can match at most one row.
  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE")
    .bind(username).first();

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    // Only counted for real accounts — see recordLoginFailure. The message stays
    // identical either way so it can't be used to enumerate usernames.
    if (user) await recordLoginFailure(env, user.username);
    return err("Incorrect username or password.", 401);
  }

  if (user.is_banned)
    return err("Your account has been banned. Contact support.", 403);

  await clearLoginFailures(env, user.username);

  // Accounts made before IP tracking have none on file. Record it once, at login,
  // and never overwrite it: the sign-up IP is what the account limit counts.
  const ip = clientIp(request);
  if (ip && ip !== "unknown" && !user.ip_address) {
    try {
      await env.DB.prepare(
        "UPDATE users SET ip_address = ? WHERE id = ? AND (ip_address IS NULL OR ip_address = '')"
      ).bind(ip, user.id).run();
    } catch { /* ip_address column not migrated yet */ }
  }

  // apply the 24h window reset on login too
  await applyWindowReset(user, env);

  const token = await signToken(env, user.id);
  return json({ token, user: publicUser(user) });
}
