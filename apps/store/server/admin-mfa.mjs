import QRCode from 'qrcode';
import { transaction } from './db.mjs';
import { LOCK_MINUTES, MAX_FAILURES, mfaKey, newRecoveryCodes, newSecret, normalizeRecoveryCode, openSecret,
  otpauthUri, recoveryHash, sealSecret, verifyTotp } from './mfa.mjs';

const error = (res, status, message, extra = {}) => res.status(status).json({ error: message, ...extra });

// Second-factor routes for Store administrators. An admin session counts as verified only after a
// TOTP or recovery code is accepted for that session; the admin() gate in app.mjs checks it.
export function registerAdminMfa(app, { db, env, account, signedIn, limitAuth, sessionKey }) {
  const key = mfaKey(env);
  function adminAccount(req, res, next) {
    if (req.account?.role !== 'admin') return error(res, 403, 'Administrator access is required.');
    if (!key) return error(res, 503, 'Administrator sign-in codes are not configured. Set STORE_MFA_KEY.');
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

  // Start (or restart) enrollment. Allowed only while no authenticator is active for the account.
  app.post('/api/mfa/setup', account, signedIn, adminAccount, limitAuth, async (req, res) => {
    const secret = newSecret();
    const { rowCount } = await db.query(
      `INSERT INTO admin_mfa(account_id,secret_enc) VALUES ($1,$2)
       ON CONFLICT (account_id) DO UPDATE SET secret_enc=excluded.secret_enc,last_step=0,failed_attempts=0,locked_until=NULL,created_at=now()
       WHERE admin_mfa.enabled_at IS NULL`, [req.account.id, sealSecret(key, req.account.id, secret)]);
    if (!rowCount) return error(res, 409, 'An authenticator is already set up for this account.');
    const uri = otpauthUri(req.account.email, secret);
    const qr = await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
    res.json({ uri, secret: uri.match(/secret=([A-Z2-7]+)/)[1], qr: 'data:image/svg+xml;base64,' + Buffer.from(qr).toString('base64') });
  });

  // Confirm enrollment with a first code; returns one-time recovery codes once.
  app.post('/api/mfa/enable', account, signedIn, adminAccount, limitAuth, async (req, res) => {
    const codes = newRecoveryCodes();
    const result = await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        'SELECT secret_enc,enabled_at,locked_until>now() AS locked FROM admin_mfa WHERE account_id=$1 FOR UPDATE', [req.account.id]);
      if (!row || row.enabled_at) return 'missing';
      if (row.locked) return 'locked';
      const step = verifyTotp(openSecret(key, req.account.id, row.secret_enc), String(req.body?.code ?? ''));
      if (step === null) { await recordFailure(client, req.account.id); return 'invalid'; }
      await client.query('UPDATE admin_mfa SET enabled_at=now(),last_step=$2,failed_attempts=0,locked_until=NULL WHERE account_id=$1', [req.account.id, step]);
      await client.query('DELETE FROM admin_recovery_codes WHERE account_id=$1', [req.account.id]);
      for (const code of codes) await client.query('INSERT INTO admin_recovery_codes(code_hash,account_id) VALUES ($1,$2)', [recoveryHash(code), req.account.id]);
      // Other sessions of this admin must verify again.
      await client.query('DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2', [req.account.id, sessionKey(req)]);
      await verifySession(client, req);
      return 'ok';
    });
    if (result === 'missing') return error(res, 409, 'Start authenticator setup again.');
    if (result === 'locked') return error(res, 429, 'Too many incorrect codes. Try again in ' + LOCK_MINUTES + ' minutes.');
    if (result === 'invalid') return error(res, 422, 'That code is incorrect or expired. Enter the current 6-digit code.');
    res.json({ recoveryCodes: codes });
  });

  // Verify this session with a current TOTP code or one unused recovery code.
  app.post('/api/mfa/verify', account, signedIn, adminAccount, limitAuth, async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const recovery = normalizeRecoveryCode(req.body?.recoveryCode);
    if (!/^\d{6}$/.test(code.replace(/\s/g, '')) && !/^[a-z2-7]{10}$/.test(recovery))
      return error(res, 422, 'Enter the 6-digit code from your authenticator app or a recovery code.');
    const result = await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        'SELECT secret_enc,last_step,locked_until>now() AS locked FROM admin_mfa WHERE account_id=$1 AND enabled_at IS NOT NULL FOR UPDATE',
        [req.account.id]);
      if (!row) return 'missing';
      if (row.locked) return 'locked';
      let accepted = false;
      if (recovery) {
        const used = await client.query(
          'UPDATE admin_recovery_codes SET used_at=now() WHERE code_hash=$1 AND account_id=$2 AND used_at IS NULL',
          [recoveryHash(recovery), req.account.id]);
        accepted = used.rowCount === 1;
      } else {
        const step = verifyTotp(openSecret(key, req.account.id, row.secret_enc), code, Number(row.last_step));
        if (step !== null) {
          await client.query('UPDATE admin_mfa SET last_step=$2 WHERE account_id=$1', [req.account.id, step]);
          accepted = true;
        }
      }
      if (!accepted) { await recordFailure(client, req.account.id); return 'invalid'; }
      await client.query('UPDATE admin_mfa SET failed_attempts=0,locked_until=NULL WHERE account_id=$1', [req.account.id]);
      await verifySession(client, req);
      const { rows: [left] } = await client.query(
        'SELECT count(*)::int AS remaining FROM admin_recovery_codes WHERE account_id=$1 AND used_at IS NULL', [req.account.id]);
      return { remaining: left.remaining };
    });
    if (result === 'missing') return error(res, 409, 'Set up an authenticator first.');
    if (result === 'locked') return error(res, 429, 'Too many incorrect codes. Try again in ' + LOCK_MINUTES + ' minutes.');
    if (result === 'invalid') return error(res, 422, 'That code is incorrect, expired or already used.');
    res.json({ verified: true, recoveryCodesRemaining: result.remaining });
  });

  return async function mfaStatus(req) {
    if (req.account?.role !== 'admin') return undefined;
    const { rows: [row] } = await db.query(
      `SELECT enabled_at IS NOT NULL AS enrolled,
         (SELECT count(*)::int FROM admin_recovery_codes WHERE account_id=$1 AND used_at IS NULL) AS remaining
       FROM admin_mfa WHERE account_id=$1`, [req.account.id]);
    return { configured: Boolean(key), enrolled: Boolean(row?.enrolled), verified: Boolean(req.mfaVerified),
      ...(req.mfaVerified && { recoveryCodesRemaining: row?.remaining ?? 0 }) };
  };
}
