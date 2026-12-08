import express from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { registerMfa } from './account-mfa.mjs';
import { registerAdminTeam } from './admin-team.mjs';
import { createCspReportReceiver } from './csp-reports.mjs';
import { enqueue, transaction } from './db.mjs';
import { commitSha, gitRef, recentErrors, releaseId, repositoryName, templateId, validLabel } from './engine.mjs';
import { event } from './jobs.mjs';
import { checkPassword, digest, hashPassword, newToken, normalizeEmail, validEmail, validPassword } from './security.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const error = (res, status, message, extra = {}) => res.status(status).json({ error: message, ...extra });
const cleanText = (value, min, max) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length >= min && text.length <= max && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
};
// One CSV cell: quoted when needed, and with a leading apostrophe when a spreadsheet would read it as a formula.
export function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}
export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_LOCK_MINUTES = 15;
// Password reset mails per account per hour (QA report D-03); more requests get the same answer but no mail.
export const RESET_MAILS_PER_HOUR = 3;
export const ADMIN_EXTENSION_DAYS = 30;
// Languages offered in the New demo dialog (Odoo language codes).
export const languages = { en_US:'English', ar_001:'Arabic', fr_FR:'French' };
// Demos that hold a slot: everything not yet removed. Running demos count toward the global cap.
const LIVE = "('requested','provisioning','ready','stopped','failed')";
const RUNNING = "('requested','provisioning','ready')";
const demoColumns = `d.id,d.kind,d.template_id,d.template_name,d.template_commit,d.odoo_release,d.company,d.label,d.language,d.host,d.status,
  d.created_at,d.ready_at,d.expires_at,d.stopped_at,d.delete_after,d.extensions_used,d.last_error,d.warning_days,d.grace_days`;
const settingsColumns = 'default_limit,running_cap,lifetime_days,extension_days,extensions_allowed,warning_days,delete_after_days,allowed_domain,revision,updated_at';

// DEMOS_TRUST_PROXY: proxies allowed to set X-Forwarded-For (a hop count such as 1, or addresses).
export function trustProxySetting(value) {
  if (value === undefined || value === '') return undefined;
  const text = String(value).trim();
  if (/^(true|false)$/i.test(text)) throw new Error('Set DEMOS_TRUST_PROXY to a hop count such as 1 or to proxy addresses, not true or false.');
  return /^\d+$/.test(text) ? Number(text) : text;
}

export const contentSecurityPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; report-uri /__csp-report";

// A fixed-window limit per client address (or per signed-in account with byAccount).
function limiter(limit, windowMs, message = 'Too many attempts. Try again in one minute.', byAccount = false) {
  const attempts = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const id = byAccount && req.account ? 'account:' + req.account.id : req.ip;
    for (const [key, record] of attempts) if (record.until <= now) attempts.delete(key);
    const record = attempts.get(id) || { count:0, until:now + windowMs };
    if (record.count >= limit || attempts.size >= 2000 && !attempts.has(id)) return error(res, 429, message);
    record.count++;
    attempts.set(id, record);
    next();
  };
}

export function demosApp({ db, engine, env = process.env }) {
  const origin = new URL(env.DEMOS_ORIGIN || 'http://127.0.0.1:4174');
  if (env.NODE_ENV === 'production' && origin.protocol !== 'https:') throw new Error('Set an HTTPS DEMOS_ORIGIN in production.');
  const demoDomain = env.DEMOS_DOMAIN || 'demos.odootec.com';
  const csp = env.DEMOS_CSP || 'enforce';
  if (!['enforce','report-only','off'].includes(csp)) throw new Error('DEMOS_CSP must be enforce, report-only or off.');
  // DEMOS_SESSION_KEY (Secret odootec-demos-session): sessions are stored as HMACs of their token,
  // so a copy of the database alone cannot be matched to a cookie.
  const sessionKey = env.DEMOS_SESSION_KEY;
  if (env.NODE_ENV === 'production' && !(sessionKey?.length >= 32)) throw new Error('Set DEMOS_SESSION_KEY (32 or more characters) in production.');
  const sessionHash = token => sessionKey ? createHmac('sha256', sessionKey).update('session:' + token).digest('hex') : digest(token);
  const cookie = origin.protocol === 'https:' ? '__Host-odootec-demos' : 'odootec-demos';
  const cookieOptions = { httpOnly:true, sameSite:'lax', secure:origin.protocol === 'https:', path:'/' };
  const app = express();
  app.disable('x-powered-by');
  const trustProxy = trustProxySetting(env.DEMOS_TRUST_PROXY);
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    if (csp !== 'off') res.set(csp === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only', contentSecurityPolicy);
    next();
  });
  if (csp !== 'off') {
    const { receive, flush } = createCspReportReceiver();
    setInterval(flush, 60_000).unref();
    app.post('/__csp-report', limiter(60, 60000), express.json({ type:'application/csp-report', limit:'8kb' }), receive);
  }
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET','HEAD'].includes(req.method) &&
        (req.get('x-demos-request') !== '1' || req.get('origin') && req.get('origin') !== origin.origin)) {
      return error(res, 403, 'Invalid request origin.');
    }
    next();
  }, express.json({ limit:'16kb' }));

  // Sign-in and code attempts per address; demo actions per account (consultants share office addresses).
  const limitAuth = limiter(Number(env.DEMOS_AUTH_RATE) || 12, 60000);
  const limitActions = limiter(30, 60000, 'Too many requests. Try again in one minute.', true);
  const limitChecks = limiter(60, 60000, 'Too many checks. Try again in one minute.', true);
  function sessionToken(req) {
    const value = req.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookie + '='))?.slice(cookie.length + 1);
    return /^[\w-]{43}$/.test(value || '') ? sessionHash(value) : null;
  }
  async function account(req, _res, next) {
    const key = sessionToken(req);
    if (key) {
      const { rows:[row] } = await db.query(
        `SELECT a.id,a.email,a.full_name,a.role,a.status,s.mfa_verified_at IS NOT NULL AS mfa_verified,
           EXISTS (SELECT 1 FROM account_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enabled
         FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.status='active'`, [key]);
      if (row) {
        const { mfa_verified, mfa_enabled, status: _status, ...profile } = row;
        req.account = profile;
        // Administrators always need a verified second factor; consultants once they turned it on.
        req.mfaVerified = mfa_verified;
        req.mfaPending = (profile.role === 'admin' || mfa_enabled) && !mfa_verified;
      }
    }
    next();
  }
  function sessionOnly(req, res, next) {
    if (!req.account) return error(res, 401, 'Sign in to continue.');
    next();
  }
  function signedIn(req, res, next) {
    if (!req.account) return error(res, 401, 'Sign in to continue.');
    if (req.mfaPending) return error(res, 403, 'Verify your sign-in code to continue.', { mfa:'required' });
    next();
  }
  function consultant(req, res, next) {
    if (req.account?.role !== 'consultant') return error(res, 403, 'This page is for consultants.');
    next();
  }
  function admin(req, res, next) {
    if (req.account?.role !== 'admin') return error(res, 403, 'Administrator access is required.');
    // Every admin API needs a session verified with an authenticator or recovery code.
    if (!req.mfaVerified) return error(res, 403, 'Verify your sign-in code to continue.', { mfa:'required' });
    next();
  }
  function needsEngine(_req, res, next) {
    if (!engine) return error(res, 503, 'The demo engine is not configured.');
    next();
  }
  async function signIn(req, res, id) {
    const token = newToken();
    await transaction(db, async client => {
      const existing = sessionToken(req);
      if (existing) await client.query('DELETE FROM sessions WHERE token_hash=$1', [existing]);
      await client.query('DELETE FROM sessions WHERE account_id=$1 AND expires_at<=now()', [id]);
      await client.query('INSERT INTO sessions(token_hash,account_id) VALUES ($1,$2)', [sessionHash(token), id]);
      await client.query('UPDATE accounts SET previous_sign_in_at=last_sign_in_at,last_sign_in_at=now() WHERE id=$1', [id]);
    });
    res.cookie(cookie, token, { ...cookieOptions, maxAge:12 * 3600000 });
  }
  const settings = async (client = db) => (await client.query('SELECT ' + settingsColumns + ' FROM settings WHERE id=1')).rows[0];
  // Run an engine call for a route and translate its errors into short answers.
  async function viaEngine(res, action, fallback = 'The demo engine is unavailable. Try again shortly.') {
    try { return await action(); }
    catch (failure) {
      if (!failure.status) throw failure;
      if ([404, 409, 422].includes(failure.status)) error(res, failure.status, failure.detail || fallback);
      else error(res, 503, fallback);
      return undefined;
    }
  }

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1 FROM settings LIMIT 1');
    res.json({ ok:true });
  });
  const { mfaStatus, confirmCode } = registerMfa(app, { db, env, account, sessionOnly, signedIn, limitAuth, sessionKey:sessionToken });
  registerAdminTeam(app, { db, account, admin, limitAuth, confirmCode, signIn });

  app.get('/api/session', account, async (req, res) => {
    const { allowed_domain } = await settings();
    res.json({ account:req.account || null, mfa:await mfaStatus(req), allowedDomain:allowed_domain, demoDomain });
  });
  app.post('/api/session', limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const { rows:[user] } = await db.query(
      'SELECT id,email,full_name,role,status,password_hash,login_locked_until>now() AS locked FROM accounts WHERE email=$1', [email]);
    // Always hash, so timing does not reveal whether the email exists.
    const valid = await checkPassword(req.body?.password, user?.password_hash);
    if (user?.locked) return error(res, 429, 'Too many failed sign-ins for this account. Try again in ' + LOGIN_LOCK_MINUTES + ' minutes or reset your password.');
    if (!valid) {
      if (user) await db.query(`UPDATE accounts SET
          failed_logins=CASE WHEN failed_logins+1>=$2 THEN 0 ELSE failed_logins+1 END,
          login_locked_until=CASE WHEN failed_logins+1>=$2 THEN now()+make_interval(mins=>$3) ELSE login_locked_until END
        WHERE id=$1`, [user.id, LOGIN_FAILURE_LIMIT, LOGIN_LOCK_MINUTES]);
      return error(res, 401, 'Email or password is incorrect.');
    }
    await db.query('UPDATE accounts SET failed_logins=0,login_locked_until=NULL WHERE id=$1 AND (failed_logins>0 OR login_locked_until IS NOT NULL)', [user.id]);
    // Only the right password learns the approval state.
    if (user.status === 'pending') return error(res, 403, 'Your account is waiting for administrator approval.', { status:'pending', email:user.email });
    if (user.status !== 'active') return error(res, 403, 'This account cannot sign in. Contact the OdooTec Demos administrator.', { status:user.status });
    await signIn(req, res, user.id);
    const { rowCount:enrolled } = await db.query('SELECT 1 FROM account_mfa WHERE account_id=$1 AND enabled_at IS NOT NULL', [user.id]);
    const { password_hash: _hash, locked: _locked, status: _status, ...profile } = user;
    res.json({ account:profile, ...((user.role === 'admin' || enrolled) && { mfa:'required' }) });
  });
  app.delete('/api/session', async (req, res) => {
    const key = sessionToken(req);
    if (key) await db.query('DELETE FROM sessions WHERE token_hash=$1', [key]);
    res.clearCookie(cookie, cookieOptions).sendStatus(204);
  });

  // Sign-up: only the allowed work domain; the account exists only after the emailed link is
  // used, and then waits for administrator approval.
  app.post('/api/accounts', limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const fullName = cleanText(req.body?.fullName, 2, 100);
    const { allowed_domain } = await settings();
    if (!fullName) return error(res, 422, 'Enter your full name.');
    if (!validEmail(email) || !email.endsWith('@' + allowed_domain)) return error(res, 422, 'Use your @' + allowed_domain + ' work email.');
    if (!validPassword(req.body?.password)) return error(res, 422, 'Choose a password of 12–128 characters.');
    const passwordHash = await hashPassword(req.body.password);
    const token = newToken(), key = digest(token);
    await transaction(db, async client => {
      // One request per address at a time, so concurrent requests cannot pass the cap together (security audit run 9).
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.signup:' || $1))", [email]);
      await client.query('DELETE FROM pending_signups WHERE expires_at<=now()');
      if ((await client.query('SELECT 1 FROM accounts WHERE email=$1', [email])).rowCount) {
        await enqueue(client, 'exists', 'exists:' + digest(email + ':' + new Date().toISOString().slice(0, 13)), { email });
      } else if ((await client.query("SELECT count(*)::int AS n FROM pending_signups WHERE email=$1 AND expires_at>now()+interval '23 hours'", [email])).rows[0].n < 3) {
        // At most 3 confirmation mails per address per hour (security audit run 7), so nobody can flood a colleague's
        // inbox from this sender. The answer stays the same either way.
        await client.query('INSERT INTO pending_signups(token_hash,email,full_name,password_hash) VALUES ($1,$2,$3,$4)', [key, email, fullName, passwordHash]);
        await enqueue(client, 'verify', 'verify:' + key, { email, token });
      } else {
        // Capped: no new mail, but the latest request's name and password replace the waiting ones, so three requests
        // from someone else cannot lock the address owner out for the hour. Each link still needs its mailbox, and now
        // the newest requester's password (security audit run 8).
        await client.query('UPDATE pending_signups SET full_name=$2,password_hash=$3 WHERE email=$1 AND expires_at>now()', [email, fullName, passwordHash]);
      }
    });
    res.status(202).json({ status:'verify' });
  });
  app.post('/api/accounts/verify', limitAuth, async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) return error(res, 422, 'Open the confirmation link from your email.');
    // The link only proves the mailbox; the password chosen in the request must come with it, so a stranger cannot
    // have a colleague activate an account whose password the stranger knows (security audit run 5).
    const password = req.body?.password;
    if (typeof password !== 'string' || !password) return error(res, 422, 'Enter the password you chose when you requested the account.');
    const { rows:[candidate] } = await db.query('SELECT password_hash FROM pending_signups WHERE token_hash=$1 AND expires_at>now()', [digest(token)]);
    if (!candidate) return error(res, 410, 'This confirmation link is expired or has already been used. Request your account again.');
    if (!await checkPassword(password, candidate.password_hash))
      return error(res, 401, 'This is not the password chosen in this account request. Try again, or request your account again.');
    const created = await transaction(db, async client => {
      const { rows:[pending] } = await client.query('DELETE FROM pending_signups WHERE token_hash=$1 AND password_hash=$2 AND expires_at>now() RETURNING *', [digest(token), candidate.password_hash]);
      if (!pending) return 'expired';
      const { allowed_domain } = await settings(client);
      if (!pending.email.endsWith('@' + allowed_domain)) return 'domain';
      const { rows:[row] } = await client.query(
        "INSERT INTO accounts(email,full_name,password_hash) VALUES ($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id,email,full_name",
        [pending.email, pending.full_name, pending.password_hash]);
      await client.query('DELETE FROM pending_signups WHERE email=$1', [pending.email]);
      if (!row) return 'exists';
      await event(client, 'account.requested', { actor:row, subject:row.email });
      const { rows:admins } = await client.query("SELECT email FROM accounts WHERE role='admin' AND status='active'");
      for (const { email } of admins)
        await enqueue(client, 'approval-request', 'approval-request:' + row.id + ':' + email, { email, subjectEmail:row.email, fullName:row.full_name });
      return row;
    });
    if (created === 'expired') return error(res, 410, 'This confirmation link is expired or has already been used. Request your account again.');
    if (created === 'domain') return error(res, 422, 'This email domain can no longer request an account.');
    if (created === 'exists') return error(res, 409, 'This email already has an account. Sign in or reset your password.');
    res.status(201).json({ status:'pending', email:created.email });
  });

  app.post('/api/password/request', limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const { rows:[row] } = await db.query("SELECT id FROM accounts WHERE email=$1 AND status IN ('active','pending')", [email]);
    if (row) {
      const token = newToken(), key = digest(token);
      await transaction(db, async client => {
        // At most RESET_MAILS_PER_HOUR reset mails per account per hour, whoever asks and from wherever, so nobody can
        // flood a mailbox with reset mails (QA report D-03). One request per account at a time, so concurrent
        // requests cannot pass the cap together. The answer stays the same either way.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.password_reset:' || $1))", [row.id]);
        await client.query("DELETE FROM password_resets WHERE created_at<=now()-interval '1 day'");
        const { rows:[sent] } = await client.query(
          "SELECT count(*)::int AS n FROM password_resets WHERE account_id=$1 AND created_at>now()-interval '1 hour'", [row.id]);
        if (sent.n >= RESET_MAILS_PER_HOUR) return;
        await client.query('INSERT INTO password_resets(token_hash,account_id) VALUES ($1,$2)', [key, row.id]);
        await enqueue(client, 'reset', 'reset:' + key, { email, token });
      });
    }
    res.sendStatus(202);
  });
  app.post('/api/password/reset', limitAuth, async (req, res) => {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token) || !validPassword(password))
      return error(res, 422, 'Open the reset link from your email and choose a password of 12–128 characters.');
    const hash = await hashPassword(password);
    const changed = await transaction(db, async client => {
      const { rows:[consumed] } = await client.query('DELETE FROM password_resets WHERE token_hash=$1 AND expires_at>now() RETURNING account_id', [digest(token)]);
      if (!consumed) return false;
      await client.query('UPDATE accounts SET password_hash=$1,failed_logins=0,login_locked_until=NULL WHERE id=$2', [hash, consumed.account_id]);
      await client.query('DELETE FROM password_resets WHERE account_id=$1', [consumed.account_id]);
      await client.query('DELETE FROM sessions WHERE account_id=$1', [consumed.account_id]);
      return true;
    });
    if (!changed) return error(res, 410, 'This reset link is expired or has already been used.');
    res.clearCookie(cookie, cookieOptions).sendStatus(204);
  });

  app.get('/api/profile', account, signedIn, async (req, res) => {
    const { rows:[row] } = await db.query('SELECT email,full_name,role,created_at,previous_sign_in_at FROM accounts WHERE id=$1', [req.account.id]);
    res.json({ profile:{ email:row.email, fullName:row.full_name, role:row.role, createdAt:row.created_at, previousSignInAt:row.previous_sign_in_at },
      mfa:await mfaStatus(req) });
  });
  app.patch('/api/profile', account, signedIn, async (req, res) => {
    const fullName = cleanText(req.body?.fullName, 2, 100);
    if (!fullName) return error(res, 422, 'Enter a full name of 2–100 characters.');
    await db.query('UPDATE accounts SET full_name=$2 WHERE id=$1', [req.account.id, fullName]);
    res.json({ profile:{ fullName } });
  });

  // ---------- Templates (consultant view) ----------
  // Templates a consultant can pick: mapped to a pinned commit and not disabled.
  function templateView(item) {
    const pinned = typeof item?.source?.revision === 'string' && commitSha.test(item.source.revision);
    return { id:item.id, name:String(item.name || item.id).slice(0, 80), odooRelease:item.source?.odooRelease ?? null,
      available:!item.disabled && pinned, commit:pinned ? item.source.revision : null };
  }
  async function engineTemplates() {
    const data = await engine.packages();
    const packages = Array.isArray(data?.packages) ? data.packages.filter(item => templateId.test(item?.id || '')) : [];
    const releases = Array.isArray(data?.releases) ? data.releases.filter(item => releaseId.test(item?.id || '')) : [];
    return { packages, releases };
  }
  const releaseLabel = (releases, id) => {
    const release = releases.find(item => item.id === id);
    return release ? release.version + ' ' + (String(release.edition).toLowerCase() === 'enterprise' ? 'Enterprise' : 'Community') : id;
  };
  app.get('/api/templates', account, signedIn, needsEngine, async (_req, res) => {
    const data = await viaEngine(res, engineTemplates);
    if (!data) return;
    res.json({ templates:data.packages.map(item => ({ ...templateView(item), release:releaseLabel(data.releases, item.source?.odooRelease) })) });
  });

  // ---------- Demos (consultant) ----------
  async function quota(client, accountId) {
    const current = await settings(client);
    const { rows:[row] } = await client.query(`SELECT a.demo_limit,
        (SELECT count(*)::int FROM demos WHERE owner_id=a.id AND kind='demo' AND status IN ${LIVE}) AS used,
        (SELECT count(*)::int FROM demos WHERE kind='demo' AND status IN ${RUNNING}) AS running
      FROM accounts a WHERE a.id=$1`, [accountId]);
    return { used:row.used, limit:row.demo_limit ?? current.default_limit, custom:row.demo_limit !== null,
      running:row.running, cap:current.running_cap, lifetimeDays:current.lifetime_days, extensionDays:current.extension_days,
      extensionsAllowed:current.extensions_allowed, warningDays:current.warning_days, deleteAfterDays:current.delete_after_days };
  }
  async function labelFree(label) {
    const { rowCount } = await db.query("SELECT 1 FROM demos WHERE label=$1 AND status<>'deleted'", [label]);
    return !rowCount && await engine.addressAvailable(label);
  }
  app.get('/api/address', account, signedIn, limitChecks, needsEngine, async (req, res) => {
    const label = req.query.name;
    if (!validLabel(label)) return res.json({ available:false, reason:'Use 3–30 lowercase letters, digits or hyphens; some names are reserved.' });
    const available = await viaEngine(res, () => labelFree(label), 'Could not check this address. Try again shortly.');
    if (available !== undefined) res.json({ available, ...(!available && { reason:'This address is taken.' }) });
  });
  app.get('/api/demos', account, signedIn, consultant, async (req, res) => {
    const { rows } = await db.query(`SELECT ${demoColumns} FROM demos d WHERE d.owner_id=$1 AND d.kind='demo' AND d.status<>'deleted'
      ORDER BY d.created_at DESC`, [req.account.id]);
    res.json({ demos:rows, quota:await quota(db, req.account.id), languages });
  });
  app.post('/api/demos', account, signedIn, consultant, limitActions, needsEngine, async (req, res) => {
    const { template, label, language } = req.body || {};
    const company = cleanText(req.body?.company, 2, 100);
    if (!templateId.test(template || '')) return error(res, 422, 'Choose a template.');
    if (!company) return error(res, 422, 'Enter a prospect or demo name of 2–100 characters.');
    if (!validLabel(label)) return error(res, 422, 'Choose an address with 3–30 lowercase letters, digits or hyphens.');
    if (!Object.hasOwn(languages, language || '')) return error(res, 422, 'Choose a language.');
    // Cheap checks first, so a full quota never calls the engine.
    const before = await quota(db, req.account.id);
    if (before.used >= before.limit) return error(res, 409, 'You already have ' + before.used + ' of ' + before.limit + ' demos. Delete one first.', { reason:'limit' });
    if (before.running >= before.cap) return error(res, 409, 'The demo capacity is full. Try again later.', { reason:'cap' });
    const picked = await viaEngine(res, async () => {
      const { packages } = await engineTemplates();
      const item = packages.find(entry => entry.id === template);
      if (!item || !templateView(item).available) return null;
      const reference = await engine.source(template);
      if (!reference) return null;
      if (!await labelFree(label)) return 'taken';
      return { item, reference };
    });
    if (picked === undefined) return;
    if (picked === null) return error(res, 422, 'This template is not available yet.');
    if (picked === 'taken') return error(res, 409, 'This address is taken. Choose another.', { reason:'address' });
    const result = await transaction(db, async client => {
      // Serialize creation so the per-consultant limit and the running cap hold.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.quota'))");
      const limits = await quota(client, req.account.id);
      if (limits.used >= limits.limit) return 'limit';
      if (limits.running >= limits.cap) return 'cap';
      const current = await settings(client);
      const { rows:[demo] } = await client.query(`INSERT INTO demos(owner_id,template_id,template_name,template_ref,template_commit,odoo_release,
          company,label,language,expires_at,warning_days,grace_days)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+make_interval(days=>$10),$11,$12) RETURNING id`,
        [req.account.id, template, String(picked.item.name || template).slice(0, 80), picked.reference, picked.item.source.revision,
          picked.item.source.odooRelease ?? null, company, label, language, current.lifetime_days, current.warning_days, current.delete_after_days]);
      await enqueue(client, 'provision', 'provision:' + demo.id, { demoId:demo.id });
      await event(client, 'demo.created', { actor:req.account, demoId:demo.id, subject:label + '.' + demoDomain,
        detail:{ template, company, commit:picked.item.source.revision } });
      return demo;
    }).catch(failure => {
      if (failure.code === '23505') return 'taken';
      throw failure;
    });
    if (result === 'limit') return error(res, 409, 'You have reached your demo limit. Delete a demo first.', { reason:'limit' });
    if (result === 'cap') return error(res, 409, 'The demo capacity is full. Try again later.', { reason:'cap' });
    if (result === 'taken') return error(res, 409, 'This address is taken. Choose another.', { reason:'address' });
    const { rows:[demo] } = await db.query(`SELECT ${demoColumns} FROM demos d WHERE d.id=$1`, [result.id]);
    res.status(201).json({ demo });
  });

  // A demo the caller may act on: their own (consultant) or any (administrator).
  async function ownDemo(req, res, client = db, lock = false) {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Demo unavailable.'), null;
    const mine = req.account.role !== 'admin';
    const { rows:[demo] } = await client.query(`SELECT ${demoColumns},d.owner_id FROM demos d
      WHERE d.id=$1 AND d.status<>'deleted' ${mine ? "AND d.owner_id=$2 AND d.kind='demo'" : ''}${lock ? ' FOR UPDATE' : ''}`,
      mine ? [req.params.id, req.account.id] : [req.params.id]);
    if (!demo) error(res, 404, 'Demo unavailable.');
    return demo || null;
  }
  async function extend(req, res, asAdmin) {
    const days = req.body?.days;
    const current = await settings();
    const maxDays = asAdmin ? ADMIN_EXTENSION_DAYS : current.extension_days;
    if (!Number.isInteger(days) || days < 1 || days > maxDays) return error(res, 422, 'Choose 1–' + maxDays + ' days.');
    const result = await transaction(db, async client => {
      const demo = await ownDemo(req, res, client, true);
      if (!demo) return null;
      if (demo.kind === 'test') return [409, 'Test demos are removed after a day and cannot be extended.'];
      if (!asAdmin) {
        if (!['provisioning','ready'].includes(demo.status)) return [409, 'Only a running demo can be extended. Ask the administrator.'];
        if (demo.extensions_used >= current.extensions_allowed)
          return [409, current.extensions_allowed === 1 ? 'This demo was already extended once. Ask the administrator.' : 'This demo has no extensions left.'];
      } else if (!['requested','provisioning','ready','stopped'].includes(demo.status)) {
        return [409, 'This demo cannot be extended.'];
      }
      // A stopped demo restarts and gets days from today; a running one from its current expiry.
      const stopped = demo.status === 'stopped';
      const { rows:[row] } = await client.query(`UPDATE demos SET
          expires_at=CASE WHEN $3 THEN now() ELSE expires_at END+make_interval(days=>$2),
          extensions_used=extensions_used+CASE WHEN $4 THEN 0 ELSE 1 END,
          warned_at=NULL
        WHERE id=$1 RETURNING expires_at`, [demo.id, days, stopped, asAdmin]);
      if (stopped) await enqueue(client, 'resume', 'resume:' + demo.id + ':' + row.expires_at.toISOString(), { demoId:demo.id });
      await event(client, 'demo.extended', { actor:req.account, demoId:demo.id, subject:demo.host || demo.label,
        detail:{ days, expiresAt:row.expires_at, restarted:stopped } });
      return [200, { expiresAt:row.expires_at, restarting:stopped }];
    });
    if (!result) return;
    if (result[0] !== 200) return error(res, ...result);
    res.json(result[1]);
  }
  async function removeDemo(req, res) {
    const result = await transaction(db, async client => {
      const demo = await ownDemo(req, res, client, true);
      if (!demo) return null;
      if (demo.status === 'removing') return [202, { status:'removing' }];
      await client.query("UPDATE demos SET status='removing',removing_at=now(),deleted_by=$2 WHERE id=$1", [demo.id, req.account.id]);
      await enqueue(client, 'remove', 'remove:' + demo.id, { demoId:demo.id });
      await event(client, 'demo.deleted', { actor:req.account, demoId:demo.id, subject:demo.host || demo.label });
      return [202, { status:'removing' }];
    });
    if (result) res.status(result[0]).json(result[1]);
  }
  // Odoo login for Open Odoo and Copy login: the engine answers with the demo's login and password.
  async function access(req, res) {
    const demo = await ownDemo(req, res);
    if (!demo) return;
    if (demo.status !== 'ready' || !demo.host) return error(res, 409, 'The demo is not ready.');
    const answer = await viaEngine(res, () => engine.access(demo.id));
    if (!answer) return;
    if (typeof answer.login !== 'string' || typeof answer.password !== 'string') return error(res, 503, 'The demo engine answered without a login.');
    await event(db, 'demo.access', { actor:req.account, demoId:demo.id, subject:demo.host });
    res.json({ login:answer.login.slice(0, 254), password:answer.password.slice(0, 200), url:'https://' + demo.host + '/web/login' });
  }
  async function newPassword(req, res) {
    const demo = await ownDemo(req, res);
    if (!demo) return;
    if (demo.status !== 'ready') return error(res, 409, 'The demo is not ready.');
    if (!await viaEngine(res, () => engine.password(demo.id))) return;
    await event(db, 'demo.password-reset', { actor:req.account, demoId:demo.id, subject:demo.host });
    res.json({ reset:true });
  }
  app.post('/api/demos/:id/extend', account, signedIn, consultant, (req, res) => extend(req, res, false));
  app.post('/api/demos/:id/access', account, signedIn, consultant, limitActions, needsEngine, access);
  app.post('/api/demos/:id/password', account, signedIn, consultant, limitActions, needsEngine, newPassword);
  app.delete('/api/demos/:id', account, signedIn, consultant, removeDemo);

  // ---------- Administration ----------
  app.get('/api/admin/overview', account, admin, async (_req, res) => {
    const current = await settings();
    const { rows:[counts] } = await db.query(`SELECT
        count(*) FILTER (WHERE kind='demo' AND status IN ${RUNNING})::int AS running,
        count(*) FILTER (WHERE kind='demo' AND status='ready' AND expires_at<=now()+make_interval(days=>warning_days))::int AS expiring,
        count(*) FILTER (WHERE status='stopped')::int AS stopped,
        count(*) FILTER (WHERE status='failed')::int AS failed,
        count(*) FILTER (WHERE kind='test' AND status<>'deleted')::int AS tests
      FROM demos`);
    const { rows:[people] } = await db.query(`SELECT count(*) FILTER (WHERE status='pending')::int AS pending,
        count(*) FILTER (WHERE status='active')::int AS active FROM accounts WHERE role='consultant'`);
    const { rows:soon } = await db.query(`SELECT ${demoColumns},a.email AS owner_email,a.full_name AS owner_name FROM demos d
      JOIN accounts a ON a.id=d.owner_id WHERE d.kind='demo' AND d.status IN ('ready','provisioning','stopped') ORDER BY coalesce(d.delete_after,d.expires_at) LIMIT 8`);
    const { rows:activity } = await db.query('SELECT at,actor_email,action,subject FROM demo_events ORDER BY at DESC LIMIT 10');
    let engineState = 'not-configured';
    if (engine) try { await engine.packages(); engineState = 'connected'; } catch { engineState = 'unreachable'; }
    res.json({ counts:{ ...counts, ...people, cap:current.running_cap }, upcoming:soon, activity, engine:engineState, demoDomain });
  });

  app.get('/api/admin/consultants', account, admin, async (_req, res) => {
    const { default_limit } = await settings();
    const { rows } = await db.query(`SELECT a.id,a.email,a.full_name,a.role,a.status,a.demo_limit,a.created_at,a.reviewed_at,a.last_sign_in_at,
        (SELECT count(*)::int FROM demos d WHERE d.owner_id=a.id AND d.kind='demo' AND d.status IN ${LIVE}) AS demos_in_use,
        EXISTS (SELECT 1 FROM account_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enrolled
      FROM accounts a WHERE a.role='consultant' ORDER BY a.created_at DESC`);
    const { rows:invitations } = await db.query(
      `SELECT i.id,i.email,i.full_name,i.created_at,i.expires_at,i.expires_at<=now() AS expired,b.email AS invited_by
       FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
       WHERE i.role='consultant' AND i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 50`);
    res.json({ consultants:rows, invitations, defaultLimit:default_limit });
  });
  // Consultants as CSV for a spreadsheet (QA report A1-C). Cells that a spreadsheet would run as a formula
  // get a leading apostrophe, so a name like =HYPERLINK(...) stays plain text.
  app.get('/api/admin/consultants.csv', account, admin, async (_req, res) => {
    const { default_limit } = await settings();
    const { rows } = await db.query(`SELECT a.full_name,a.email,a.status,a.demo_limit,a.created_at,a.last_sign_in_at,
        (SELECT count(*)::int FROM demos d WHERE d.owner_id=a.id AND d.kind='demo' AND d.status IN ${LIVE}) AS demos_in_use,
        EXISTS (SELECT 1 FROM account_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enrolled
      FROM accounts a WHERE a.role='consultant' ORDER BY a.full_name, a.email`);
    const header = ['Name','Email','Status','Demos in use','Demo limit','Authenticator','Requested','Last sign-in'];
    const lines = [header, ...rows.map(row => [row.full_name, row.email, row.status, row.demos_in_use,
      row.demo_limit ?? 'default (' + default_limit + ')', row.mfa_enrolled ? 'on' : 'off',
      row.created_at?.toISOString() ?? '', row.last_sign_in_at?.toISOString() ?? ''])].map(cells => cells.map(csvCell).join(','));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="odootec-demos-consultants-' + new Date().toISOString().slice(0, 10) + '.csv"');
    res.send('\ufeff' + lines.join('\r\n') + '\r\n');
  });
  async function consultantChange(req, res, change) {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Consultant unavailable.');
    const result = await transaction(db, async client => {
      const { rows:[person] } = await client.query("SELECT id,email,full_name,status FROM accounts WHERE id=$1 AND role='consultant' FOR UPDATE", [req.params.id]);
      if (!person) return [404, { error:'Consultant unavailable.' }];
      return change(client, person);
    });
    res.status(result[0]).json(result[1]);
  }
  // Disabling stops the consultant's demos at the next sweep; they are deleted after the grace period.
  async function stopAllDemos(client, ownerId) {
    await client.query(`UPDATE demos SET expires_at=least(expires_at,now()) WHERE owner_id=$1 AND status IN ${RUNNING}`, [ownerId]);
  }
  app.post('/api/admin/consultants/:id/decision', account, admin, (req, res) => {
    const decision = req.body?.decision;
    if (!['approve','decline'].includes(decision)) return error(res, 422, 'Choose Approve or Decline.');
    return consultantChange(req, res, async (client, person) => {
      if (person.status !== 'pending') return [409, { error:'This request was already reviewed.' }];
      const status = decision === 'approve' ? 'active' : 'declined';
      await client.query('UPDATE accounts SET status=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$1', [person.id, status, req.account.id]);
      await enqueue(client, decision === 'approve' ? 'approved' : 'declined', 'decision:' + person.id + ':' + status, { email:person.email });
      await event(client, decision === 'approve' ? 'account.approved' : 'account.declined', { actor:req.account, subject:person.email });
      return [200, { status }];
    });
  });
  app.post('/api/admin/consultants/:id/status', account, admin, (req, res) => {
    const status = req.body?.status;
    if (!['active','disabled'].includes(status)) return error(res, 422, 'Choose Enable or Disable.');
    return consultantChange(req, res, async (client, person) => {
      if (person.status === 'pending') return [409, { error:'Approve or decline this request first.' }];
      if (person.status === status) return [200, { status }];
      await client.query('UPDATE accounts SET status=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$1', [person.id, status, req.account.id]);
      if (status === 'disabled') {
        await client.query('DELETE FROM sessions WHERE account_id=$1', [person.id]);
        await stopAllDemos(client, person.id);
      }
      await event(client, status === 'active' ? 'account.enabled' : 'account.disabled', { actor:req.account, subject:person.email });
      return [200, { status }];
    });
  });
  app.patch('/api/admin/consultants/:id', account, admin, (req, res) => {
    const limit = req.body?.demoLimit;
    if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 50)) return error(res, 422, 'Enter a limit of 0–50 demos, or use the default.');
    return consultantChange(req, res, async (client, person) => {
      await client.query('UPDATE accounts SET demo_limit=$2 WHERE id=$1', [person.id, limit]);
      await event(client, 'account.limit-changed', { actor:req.account, subject:person.email, detail:{ demoLimit:limit } });
      return [200, { demoLimit:limit }];
    });
  });

  app.get('/api/admin/demos', account, admin, async (req, res) => {
    const status = req.query.status ?? 'live';
    if (!['live','all','deleted','failed','stopped'].includes(status)) return error(res, 422, 'Choose a status filter.');
    const where = { live:"d.status<>'deleted'", all:'true', deleted:"d.status='deleted'", failed:"d.status='failed'", stopped:"d.status='stopped'" }[status];
    // ?owner=<account id>: one consultant's demos only, so the 500-row cap applies per consultant.
    const owner = req.query.owner || null;
    if (owner !== null && (typeof owner !== 'string' || !uuid.test(owner))) return error(res, 422, 'Choose a consultant.');
    const { rows } = await db.query(`SELECT ${demoColumns},a.email AS owner_email,a.full_name AS owner_name FROM demos d
      JOIN accounts a ON a.id=d.owner_id WHERE ${where} AND ($1::uuid IS NULL OR d.owner_id=$1) ORDER BY d.created_at DESC LIMIT 500`, [owner]);
    res.json({ demos:rows });
  });
  app.get('/api/admin/demos/:id/logs', account, admin, needsEngine, async (req, res) => {
    const demo = await ownDemo(req, res);
    if (!demo) return;
    if (['requested','removing'].includes(demo.status)) return res.json({ errors:[], lastError:demo.last_error });
    try {
      const logs = await engine.logs(demo.id);
      res.json({ errors:recentErrors(logs), lastError:demo.last_error });
    } catch (failure) {
      if (!failure.status) throw failure;
      res.json({ errors:[], lastError:demo.last_error, unavailable:true });
    }
  });
  app.post('/api/admin/demos/:id/extend', account, admin, (req, res) => extend(req, res, true));
  // Retry a demo the engine refused before accepting it (for example "The approved SaaS template is
  // unavailable" after an image update): same demo, address and expiry, with the template's current
  // reference. A demo the engine accepted has an engine record of its own and is deleted instead.
  app.post('/api/admin/demos/:id/retry', account, admin, limitActions, needsEngine, async (req, res) => {
    const demo = await ownDemo(req, res);
    if (!demo) return;
    if (demo.kind !== 'demo' || demo.status !== 'failed') return error(res, 409, 'Only a failed demo can be retried.');
    if (new Date(demo.expires_at) <= new Date()) return error(res, 409, 'This demo has expired. Delete it and create a new one.');
    const picked = await viaEngine(res, async () => {
      try { await engine.status(demo.id); return 'accepted'; }
      catch (failure) { if (failure.status !== 404) throw failure; }
      const { packages } = await engineTemplates();
      const item = packages.find(entry => entry.id === demo.template_id);
      if (!item || !templateView(item).available) return null;
      const reference = await engine.source(demo.template_id);
      if (!reference) return null;
      if (!await engine.addressAvailable(demo.label)) return 'taken';
      return { item, reference };
    });
    if (picked === undefined) return;
    if (picked === 'accepted') return error(res, 409, 'The demo engine already started this demo. Delete it and create a new one.');
    if (picked === null) return error(res, 422, 'This template is not available yet.');
    if (picked === 'taken') return error(res, 409, 'This address is taken. Delete the demo and create it with another address.');
    const result = await transaction(db, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.quota'))");
      const limits = await quota(client, demo.owner_id);
      if (limits.running >= limits.cap) return 'cap';
      const { rows:[updated] } = await client.query(`UPDATE demos SET status='requested',last_error=NULL,template_ref=$2,
          template_commit=$3,odoo_release=$4 WHERE id=$1 AND status='failed' RETURNING id`,
        [demo.id, picked.reference, picked.item.source.revision, picked.item.source.odooRelease ?? null]);
      if (!updated) return 'changed';
      await enqueue(client, 'provision', 'provision:' + demo.id + ':retry:' + randomUUID(), { demoId:demo.id });
      await event(client, 'demo.retried', { actor:req.account, demoId:demo.id, subject:demo.label,
        detail:{ template:demo.template_id, commit:picked.item.source.revision } });
      return 'ok';
    });
    if (result === 'cap') return error(res, 409, 'The demo capacity is full. Try again later.', { reason:'cap' });
    if (result === 'changed') return error(res, 409, 'This demo changed meanwhile. Refresh and try again.');
    const { rows:[fresh] } = await db.query(`SELECT ${demoColumns} FROM demos d WHERE d.id=$1`, [demo.id]);
    res.json({ demo:fresh });
  });
  app.post('/api/admin/demos/:id/access', account, admin, limitActions, needsEngine, access);
  app.post('/api/admin/demos/:id/password', account, admin, limitActions, needsEngine, newPassword);
  app.delete('/api/admin/demos/:id', account, admin, removeDemo);

  // ---------- Templates (administrator, stored by the engine) ----------
  app.get('/api/admin/templates', account, admin, needsEngine, async (_req, res) => {
    const data = await viaEngine(res, () => engine.packages());
    if (!data) return;
    const { rows:counts } = await db.query(`SELECT template_id,count(*) FILTER (WHERE kind='demo' AND status IN ${RUNNING})::int AS running,
        count(*) FILTER (WHERE kind='demo' AND status IN ${LIVE})::int AS live FROM demos GROUP BY template_id`);
    const { rows:tests } = await db.query(`SELECT ${demoColumns} FROM demos d WHERE d.kind='test' AND d.status<>'deleted' ORDER BY d.created_at DESC`);
    const byId = Object.fromEntries(counts.map(row => [row.template_id, row]));
    const packages = (Array.isArray(data.packages) ? data.packages : []).filter(item => templateId.test(item?.id || ''))
      .map(item => ({ id:item.id, name:item.name, disabled:Boolean(item.disabled), revision:item.revision ?? null,
        source:item.source ? { repository:item.source.repository, ref:item.source.ref, revision:item.source.revision ?? null,
          odooRelease:item.source.odooRelease ?? null } : null,
        running:byId[item.id]?.running ?? 0, live:byId[item.id]?.live ?? 0 }));
    res.json({ templates:packages, releases:Array.isArray(data.releases) ? data.releases : [], tests, demoDomain });
  });
  function sourceInput(source) {
    if (source === null) return null;
    if (!source || typeof source !== 'object' || !repositoryName.test(source.repository || '') || !gitRef.test(source.ref || '') ||
        (source.commitSha !== undefined && source.commitSha !== null && !commitSha.test(source.commitSha)) || !releaseId.test(source.odooRelease || '')) return undefined;
    return { repository:source.repository, ref:source.ref, ...(source.commitSha && { commitSha:source.commitSha }), odooRelease:source.odooRelease };
  }
  app.patch('/api/admin/templates/:id', account, admin, needsEngine, async (req, res) => {
    const id = req.params.id;
    const name = cleanText(req.body?.name, 2, 60);
    const source = sourceInput(req.body?.source);
    const revision = req.body?.revision ?? null;
    if (!templateId.test(id)) return error(res, 422, 'Use a template id of 2–31 lowercase letters, digits or hyphens.');
    if (!name) return error(res, 422, 'Enter a template name of 2–60 characters.');
    if (source === undefined) return error(res, 422, 'Enter a GitHub repository (owner/name), a branch or commit, and an Odoo version.');
    if (revision !== null && (typeof revision !== 'string' || !uuid.test(revision))) return error(res, 422, 'Reload the templates and try again.');
    const body = { name, disabled:Boolean(req.body?.disabled), source, revision };
    const saved = await viaEngine(res, () => engine.savePackage(id, body), 'The demo engine could not save the template.');
    if (!saved) return;
    await event(db, 'template.saved', { actor:req.account, subject:id, detail:{ name, disabled:body.disabled, source } });
    res.json({ saved:true });
  });
  // Repository and branch pickers: what the GitHub App can read on each allowed account.
  app.get('/api/admin/templates/repositories', account, admin, needsEngine, async (_req, res) => {
    const data = await viaEngine(res, () => engine.repositories(), 'Could not list GitHub repositories.');
    if (!data) return;
    const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
    const repositories = (Array.isArray(data.repositories) ? data.repositories : [])
      .filter(item => repositoryName.test(item?.repository || '') && login.test(item?.account || ''))
      .map(item => ({ account:item.account, accountType:item.accountType === 'Organization' ? 'Organization' : 'User', repository:item.repository,
        private:Boolean(item.private), defaultBranch:gitRef.test(item.defaultBranch || '') ? item.defaultBranch : 'main' }));
    const accounts = (Array.isArray(data.accounts) ? data.accounts : []).filter(item => login.test(item || ''));
    res.json({ accounts, repositories });
  });
  app.get('/api/admin/templates/branches', account, admin, needsEngine, async (req, res) => {
    const { repository } = req.query;
    if (!repositoryName.test(repository || '')) return error(res, 422, 'Choose a GitHub repository first.');
    const data = await viaEngine(res, () => engine.branches(repository), 'Could not list branches.');
    if (!data) return;
    const branches = (Array.isArray(data.branches) ? data.branches : []).filter(name => gitRef.test(name || '')).slice(0, 500);
    res.json({ defaultBranch:gitRef.test(data.defaultBranch || '') ? data.defaultBranch : branches[0] ?? null, branches });
  });
  app.get('/api/admin/templates/commits', account, admin, needsEngine, async (req, res) => {
    const { repository, ref } = req.query;
    const page = req.query.page ?? '1';
    if (!repositoryName.test(repository || '') || !gitRef.test(ref || '') || !/^[1-9][0-9]{0,2}$/.test(page))
      return error(res, 422, 'Enter a GitHub repository and a branch first.');
    const data = await viaEngine(res, () => engine.commits(repository, ref, Number(page)), 'Could not list commits.');
    if (!data) return;
    const commits = (Array.isArray(data.commits) ? data.commits : []).filter(item => commitSha.test(item?.sha || ''))
      .map(item => ({ sha:item.sha, message:String(item.message ?? '').split('\n')[0].slice(0, 200), author:String(item.author ?? '').slice(0, 100), date:item.date ?? null }));
    res.json({ commits, next:Number.isInteger(data.next) ? data.next : null });
  });
  // Test this commit: a throwaway demo owned by the administrator, outside every limit, removed after a day.
  app.post('/api/admin/templates/:id/test', account, admin, limitActions, needsEngine, async (req, res) => {
    const id = req.params.id;
    const source = sourceInput(req.body?.source);
    if (!templateId.test(id)) return error(res, 404, 'Template unavailable.');
    if (!source) return error(res, 422, 'Choose a repository, a branch or commit, and an Odoo version to test.');
    const demoId = randomUUID();
    const label = ('test-' + id).slice(0, 25).replace(/-+$/, '') + '-' + demoId.slice(0, 4);
    const { rows:[demo] } = await transaction(db, async client => {
      const created = await client.query(`INSERT INTO demos(id,owner_id,kind,template_id,template_name,template_commit,odoo_release,test_source,
          company,label,language,expires_at,warning_days,grace_days)
        VALUES ($1,$2,'test',$3,$4,$5,$6,$7,'Template test',$8,'en_US',now()+interval '1 day',0,0) RETURNING id,label`,
        [demoId, req.account.id, id, cleanText(req.body?.name, 2, 60) || id, source.commitSha ?? null, source.odooRelease, source, label]);
      await enqueue(client, 'provision', 'provision:' + demoId, { demoId });
      await event(client, 'template.test', { actor:req.account, demoId, subject:id, detail:{ source, label } });
      return created;
    });
    res.status(201).json({ demo:{ id:demo.id, label:demo.label, host:demo.label + '.' + demoDomain } });
  });

  // ---------- Settings and activity ----------
  app.get('/api/admin/settings', account, admin, async (_req, res) => res.json({ settings:await settings() }));
  const settingRanges = { default_limit:[0,50], running_cap:[0,500], lifetime_days:[1,60], extension_days:[0,30], extensions_allowed:[0,5],
    warning_days:[0,30], delete_after_days:[0,30] };
  app.put('/api/admin/settings', account, admin, async (req, res) => {
    const input = req.body || {};
    for (const [key, [min, max]] of Object.entries(settingRanges))
      if (!Number.isInteger(input[key]) || input[key] < min || input[key] > max) return error(res, 422, 'Enter whole numbers in the allowed ranges.', { field:key });
    const domain = typeof input.allowed_domain === 'string' ? input.allowed_domain.trim().toLowerCase() : '';
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain) || domain.length > 100)
      return error(res, 422, 'Enter an email domain such as odootec.com.', { field:'allowed_domain' });
    if (input.warning_days >= input.lifetime_days) return error(res, 422, 'The warning must come before the demo expires.', { field:'warning_days' });
    const values = Object.keys(settingRanges).map(key => input[key]);
    const result = await transaction(db, async client => {
      const { rows:[row] } = await client.query(`UPDATE settings SET ${Object.keys(settingRanges).map((key, i) => key + '=$' + (i + 1)).join(',')},
          allowed_domain=$8,revision=gen_random_uuid(),updated_at=now(),updated_by=$9 WHERE id=1 AND revision=$10 RETURNING ${settingsColumns}`,
        [...values, domain, req.account.id, uuid.test(input.revision || '') ? input.revision : '00000000-0000-0000-0000-000000000000']);
      if (row) await event(client, 'settings.changed', { actor:req.account, detail:{ ...Object.fromEntries(Object.keys(settingRanges).map((key, i) => [key, values[i]])), allowed_domain:domain } });
      return row;
    });
    if (!result) return error(res, 409, 'The settings were changed by someone else. Reload and try again.');
    res.json({ settings:result });
  });
  app.get('/api/admin/activity', account, admin, async (req, res) => {
    const before = req.query.before;
    if (before !== undefined && (typeof before !== 'string' || Number.isNaN(Date.parse(before)))) return error(res, 422, 'Invalid page.');
    const { rows } = await db.query(`SELECT e.id,e.at,e.actor_email,e.action,e.subject,e.detail,e.demo_id,d.label AS demo_label
      FROM demo_events e LEFT JOIN demos d ON d.id=e.demo_id WHERE ($1::timestamptz IS NULL OR e.at<$1) ORDER BY e.at DESC LIMIT 101`, [before ?? null]);
    res.json({ events:rows.slice(0, 100), more:rows.length > 100 });
  });

  app.use('/api', (_req, res) => error(res, 404, 'Endpoint unavailable.'));
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  // The app page is never stored, so after sign-out the browser cannot show a signed-in page again from its
  // cache or with Back (QA report D-01). Hashed files under /assets keep their cache time.
  const page = (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile('index.html', { root:dist }, failure => failure && !res.headersSent && res.status(404).end());
  };
  app.get('/index.html', page);
  app.use(express.static(dist, { index:false, maxAge:3600000 }));
  app.get(/.*/, page);
  app.use((failure, _req, res, _next) => {
    if (failure.status === 400 || failure.status === 413) return error(res, failure.status, 'Invalid request body.');
    console.error('Demos request failed', failure.code || failure.name);
    error(res, 500, 'Something went wrong. Try again.');
  });
  return app;
}
