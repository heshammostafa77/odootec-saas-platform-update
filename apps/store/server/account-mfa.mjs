import QRCode from 'qrcode';
import { transaction } from './db.mjs';
import { LOCK_MINUTES, MAX_FAILURES, mfaKey, newRecoveryCodes, newSecret, normalizeRecoveryCode, openSecret,
  otpauthUri, recoveryHash, sealSecret, verifyTotp } from './mfa.mjs';

const error = (res, status, message, extra = {}) => res.status(status).json({ error: message, ...extra });
const lockedMessage = 'Too many incorrect codes. Try again in ' + LOCK_MINUTES + ' minutes.';

// Second-factor (TOTP) routes for every Store account. Administrators must enroll and verify each
// session (the admin() gate in app.mjs checks it); customers may turn it on from their profile, and
// then every sign-in asks for a code too (the signedIn() gate). The tables keep their original
// admin_mfa / admin_recovery_codes names; they hold rows for both roles.
//
// sessionOnly: a session exists, even if its second factor is still pending (setup and verify).
// signedIn: a fully signed-in session (profile changes: disable, replace).
export function registerMfa(app, { db, env, account, sessionOnly, signedIn, limitAuth, sessionKey }) {
  const key = mfaKey(env);
  function configured(_req, res, next) {
    if (!key) return error(res, 503, 'Sign-in codes are not configured on this Store. Set STORE_MFA_KEY.');
    next();
  }
  const verifySession = (client, req) => client.query(
    'UPDATE sessions SET mfa_verified_at=now() WHERE token_hash=$1 AND account_id=$2', [sessionKey(req), req.account.id]);
  async function recordFailure(client, id) {
    await client.query(`UPDATE admin_mfa SET
        failed_attempts=CASE WHEN failed_attempts+1>=$2 THEN 0 ELSE failed_attempts+1 END,
        locked_until=CASE WHEN failed_attempts+1>=$2 THEN now()+make_interval(mins=>$3) ELSE locked_until END
      WHERE account_id=$1`, [id, MAX_FAILURES, LOCK_MINUTES]);
  }
  async function enrollment(secret, email) {
    const uri = otpauthUri(email, secret);
    const qr = await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
    return { uri, secret: uri.match(/secret=([A-Z2-7]+)/)[1], qr: 'data:image/svg+xml;base64,' + Buffer.from(qr).toString('base64') };
  }
  // A 6-digit TOTP code or a recovery code from the request body, or null when neither is well formed.
  function suppliedCode(req) {
    const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
    const recovery = normalizeRecoveryCode(req.body?.recoveryCode);
    if (/^\d{6}$/.test(code)) return { code };
    if (/^[a-z2-7]{10}$/.test(recovery)) return { recovery };
    return null;
  }
  const codeFormat = 'Enter the 6-digit code from your authenticator app or a recovery code.';
  // Checks the account's active authenticator inside a transaction. Returns 'missing', 'locked',
  // 'invalid' (failure recorded) or 'ok' (code consumed, failure count cleared).
  async function checkCurrent(client, id, supplied) {
    const { rows: [row] } = await client.query(
      'SELECT secret_enc,last_step,locked_until>now() AS locked FROM admin_mfa WHERE account_id=$1 AND enabled_at IS NOT NULL FOR UPDATE', [id]);
    if (!row) return 'missing';
    if (row.locked) return 'locked';
    let accepted = false;
    if (supplied.recovery) {
      const used = await client.query(
        'UPDATE admin_recovery_codes SET used_at=now() WHERE code_hash=$1 AND account_id=$2 AND used_at IS NULL',
        [recoveryHash(supplied.recovery), id]);
      accepted = used.rowCount === 1;
    } else {
      const step = verifyTotp(openSecret(key, id, row.secret_enc), supplied.code, Number(row.last_step));
      if (step !== null) {
        await client.query('UPDATE admin_mfa SET last_step=$2 WHERE account_id=$1', [id, step]);
        accepted = true;
      }
    }
    if (!accepted) { await recordFailure(client, id); return 'invalid'; }
    await client.query('UPDATE admin_mfa SET failed_attempts=0,locked_until=NULL WHERE account_id=$1', [id]);
    return 'ok';
  }
  async function storeRecoveryCodes(client, id, codes) {
    await client.query('DELETE FROM admin_recovery_codes WHERE account_id=$1', [id]);
    for (const code of codes) await client.query('INSERT INTO admin_recovery_codes(code_hash,account_id) VALUES ($1,$2)', [recoveryHash(code), id]);
  }
  function answer(res, result, invalid = 'That code is incorrect, expired or already used.') {
    if (result === 'missing') return error(res, 409, 'Set up an authenticator first.'), true;
    if (result === 'locked') return error(res, 429, lockedMessage), true;
    if (result === 'invalid') return error(res, 422, invalid), true;
    return false;
  }

  // Start (or restart) enrollment. Allowed only while no authenticator is active for the account.
  app.post('/api/mfa/setup', account, sessionOnly, configured, limitAuth, async (req, res) => {
    const secret = newSecret();
    const { rowCount } = await db.query(
      `INSERT INTO admin_mfa(account_id,secret_enc) VALUES ($1,$2)
       ON CONFLICT (account_id) DO UPDATE SET secret_enc=excluded.secret_enc,pending_secret_enc=NULL,last_step=0,failed_attempts=0,locked_until=NULL,created_at=now()
       WHERE admin_mfa.enabled_at IS NULL`, [req.account.id, sealSecret(key, req.account.id, secret)]);
    if (!rowCount) return error(res, 409, 'An authenticator is already set up for this account.');
    res.json(await enrollment(secret, req.account.email));
  });

  // Confirm enrollment with a first code; returns one-time recovery codes once.
  app.post('/api/mfa/enable', account, sessionOnly, configured, limitAuth, async (req, res) => {
    const codes = newRecoveryCodes();
    const result = await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        'SELECT secret_enc,enabled_at,locked_until>now() AS locked FROM admin_mfa WHERE account_id=$1 FOR UPDATE', [req.account.id]);
      if (!row || row.enabled_at) return 'missing';
      if (row.locked) return 'locked';
      const step = verifyTotp(openSecret(key, req.account.id, row.secret_enc), String(req.body?.code ?? ''));
      if (step === null) { await recordFailure(client, req.account.id); return 'invalid'; }
      await client.query('UPDATE admin_mfa SET enabled_at=now(),last_step=$2,failed_attempts=0,locked_until=NULL WHERE account_id=$1', [req.account.id, step]);
      await storeRecoveryCodes(client, req.account.id, codes);
      // Other sessions of this account must verify again.
      await client.query('DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2', [req.account.id, sessionKey(req)]);
      await verifySession(client, req);
      return 'ok';
    });
    if (result === 'missing') return error(res, 409, 'Start authenticator setup again.');
    if (answer(res, result, 'That code is incorrect or expired. Enter the current 6-digit code.')) return;
    res.json({ recoveryCodes: codes });
  });

  // Verify this session with a current TOTP code or one unused recovery code.
  app.post('/api/mfa/verify', account, sessionOnly, configured, limitAuth, async (req, res) => {
    const supplied = suppliedCode(req);
    if (!supplied) return error(res, 422, codeFormat);
    const result = await transaction(db, async client => {
      const checked = await checkCurrent(client, req.account.id, supplied);
      if (checked !== 'ok') return checked;
      await verifySession(client, req);
      const { rows: [left] } = await client.query(
        'SELECT count(*)::int AS remaining FROM admin_recovery_codes WHERE account_id=$1 AND used_at IS NULL', [req.account.id]);
      return { remaining: left.remaining };
    });
    if (answer(res, result)) return;
    res.json({ verified: true, recoveryCodesRemaining: result.remaining });
  });

  // Customers may turn sign-in codes off with a current code; administrators always need them.
  app.post('/api/mfa/disable', account, signedIn, configured, limitAuth, async (req, res) => {
    if (req.account.role === 'admin') return error(res, 403, 'Administrator accounts must keep two-factor authentication on.');
    const supplied = suppliedCode(req);
    if (!supplied) return error(res, 422, codeFormat);
    const result = await transaction(db, async client => {
      const checked = await checkCurrent(client, req.account.id, supplied);
      if (checked !== 'ok') return checked;
      await client.query('DELETE FROM admin_recovery_codes WHERE account_id=$1', [req.account.id]);
      await client.query('DELETE FROM admin_mfa WHERE account_id=$1', [req.account.id]);
      return 'ok';
    });
    if (answer(res, result)) return;
    res.json({ enrolled: false });
  });

  // Move to a new device: a current code starts it, a code from the new device finishes it.
  // The old authenticator keeps working until the new one is confirmed.
  app.post('/api/mfa/replace', account, signedIn, configured, limitAuth, async (req, res) => {
    const supplied = suppliedCode(req);
    if (!supplied) return error(res, 422, codeFormat);
    const secret = newSecret();
    const result = await transaction(db, async client => {
      const checked = await checkCurrent(client, req.account.id, supplied);
      if (checked !== 'ok') return checked;
      await client.query('UPDATE admin_mfa SET pending_secret_enc=$2 WHERE account_id=$1', [req.account.id, sealSecret(key, req.account.id, secret)]);
      return 'ok';
    });
    if (answer(res, result)) return;
    res.json(await enrollment(secret, req.account.email));
  });
  app.post('/api/mfa/replace/confirm', account, signedIn, configured, limitAuth, async (req, res) => {
    const codes = newRecoveryCodes();
    const result = await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        'SELECT pending_secret_enc,locked_until>now() AS locked FROM admin_mfa WHERE account_id=$1 AND enabled_at IS NOT NULL FOR UPDATE',
        [req.account.id]);
      if (!row?.pending_secret_enc) return 'missing';
      if (row.locked) return 'locked';
      const step = verifyTotp(openSecret(key, req.account.id, row.pending_secret_enc), String(req.body?.code ?? ''));
      if (step === null) { await recordFailure(client, req.account.id); return 'invalid'; }
      await client.query(`UPDATE admin_mfa SET secret_enc=pending_secret_enc,pending_secret_enc=NULL,enabled_at=now(),last_step=$2,
        failed_attempts=0,locked_until=NULL WHERE account_id=$1`, [req.account.id, step]);
      await storeRecoveryCodes(client, req.account.id, codes);
      await client.query('DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2', [req.account.id, sessionKey(req)]);
      await verifySession(client, req);
      return 'ok';
    });
    if (result === 'missing') return error(res, 409, 'Start the new device setup again.');
    if (answer(res, result, 'That code is incorrect or expired. Enter the current 6-digit code from the new device.')) return;
    res.json({ recoveryCodes: codes });
  });

  // Step-up check for sensitive admin actions: a current code (or recovery code) from req.body.
  // Run inside the action's transaction. Returns null when accepted, else [status, message].
  async function confirmCode(client, req) {
    if (!key) return [503, 'Sign-in codes are not configured on this Store. Set STORE_MFA_KEY.'];
    const supplied = suppliedCode(req);
    if (!supplied) return [422, 'Enter a current 6-digit code from your authenticator app to confirm.'];
    const checked = await checkCurrent(client, req.account.id, supplied);
    return { ok: null, missing: [409, 'Set up an authenticator first.'], locked: [429, lockedMessage],
      invalid: [422, 'That code is incorrect, expired or already used.'] }[checked];
  }

  // Second-factor state for /api/session and the profile. pending means the session must verify first.
  return { confirmCode, mfaStatus: async function mfaStatus(req) {
    if (!req.account) return undefined;
    const { rows: [row] } = await db.query(
      `SELECT enabled_at IS NOT NULL AS enrolled, enabled_at,
         (SELECT count(*)::int FROM admin_recovery_codes WHERE account_id=$1 AND used_at IS NULL) AS remaining
       FROM admin_mfa WHERE account_id=$1`, [req.account.id]);
    const enrolled = Boolean(row?.enrolled);
    const required = req.account.role === 'admin';
    const verified = Boolean(req.mfaVerified);
    return { configured: Boolean(key), required, enrolled, verified, pending: (required || enrolled) && !verified,
      ...(enrolled && verified && { enabledAt: row.enabled_at, recoveryCodesRemaining: row.remaining }) };
  } };
}
