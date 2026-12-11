import express from 'express';
import { markRetiredTargets } from './rollout-history.mjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { enqueue, transaction } from './db.mjs';
import { mailKinds } from './jobs.mjs';
import { checkPassword, digest, hashPassword, newToken, normalizeEmail, validEmail, validPassword } from './security.mjs';
import { validTenantAccess } from './tenant-access.mjs';
import { safeInstanceUrl } from './hmlab.mjs';
import { customerMetrics } from './monitoring.mjs';
import { createCspReportReceiver } from './csp-reports.mjs';
import { registerMfa } from './account-mfa.mjs';
import { registerAdminTeam } from './admin-team.mjs';
import { billingClient, registerPricing } from './billing.mjs';
import { registerProvisioningSteps } from './provisioning-steps.mjs';
import { clearLicenceSuspension, extendGrace, licenceColumns } from './licence.mjs';

const solutions = new Set(['construction', 'property', 'fund']);
const terms = new Set([1, 3, 6, 12, 24]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const projection = 'id, solution, term, seats, status, requested_at, reviewed_at, instance_url, ready_at, odoo_subdomain, company_name, deleted_at';
// Licence state (active users, expiry, open violations) for ready subscriptions; null elsewhere.
const licence = row => {
  const {active_users, users_checked_at, expires_at, licence_violations, ...rest} = row;
  return {...rest, licence: rest.status==='ready' && !rest.deleted_at && (users_checked_at || expires_at || licence_violations?.length) ? {
    activeUsers:active_users, usersCheckedAt:users_checked_at, expiresAt:expires_at, violations:licence_violations || []} : null};
};
const validSubdomain = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(value)
  && !/^(?:saas-|xn--)/.test(value)
  && !['admin','api','app','mail','portal','registry','sftp','store','support','www'].includes(value);
const error = (res, status, message) => res.status(status).json({ error: message });
export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_LOCK_MINUTES = 15;
// Password reset mails per account per hour, whoever asks (Forgot password or an administrator), so nobody can
// flood a customer's inbox (same cap as the Demos portal, QA report D-03). Extra requests get the same answer.
export const RESET_MAILS_PER_HOUR = 3;
// Sign-up confirmation mails per address per hour (same cap as the Demos portal, security audit run 7).
export const SIGNUP_MAILS_PER_HOUR = 3;

// STORE_TRUST_PROXY tells Express which proxies may set X-Forwarded-For, so req.ip (and the
// sign-in rate limit) uses the real client. A whole number is a hop count: HMLAB uses 1, the
// Envoy pod in front of the Store. Other values are Express address lists such as
// "loopback" or "10.0.0.0/8". true/false are refused: trusting every hop lets anyone forge their address.
export function trustProxySetting(value) {
  if (value === undefined || value === '') return undefined;
  const text = String(value).trim();
  if (/^(true|false)$/i.test(text)) throw new Error('Set STORE_TRUST_PROXY to a hop count such as 1 or to proxy addresses, not true or false.');
  return /^\d+$/.test(text) ? Number(text) : text;
}

// Bearer-token SaaS report for the HMLAB portal. Serve it from storeInternalApp, which is
// published only on the cluster-internal Service port and never routed through the Gateway.
function saasReport(db, env) {
  return async (req, res) => {
    const token = env.STORE_REPORT_TOKEN;
    const hash = value => Buffer.from(digest(value), 'hex');
    if (!token || !timingSafeEqual(hash(req.get('authorization') || ''), hash('Bearer ' + token))) {
      return error(res, 403, 'SaaS subscription reporting access denied.');
    }
    const page = req.query.page ?? '1';
    const id = req.query.id;
    const search = req.query.q ?? '';
    if (id !== undefined && (typeof id !== 'string' || !uuid.test(id))) return error(res, 422, 'Invalid subscription.');
    if (typeof page !== 'string' || !/^[1-9][0-9]{0,5}$/.test(page)) return error(res, 422, 'Invalid page.');
    if (typeof search !== 'string' || search.length > 120) return error(res, 422, 'Invalid search.');
    const projectReport = `SELECT s.id, coalesce(s.company_name,a.company) AS company, s.solution, s.term, s.seats, s.status, s.reviewed_at, s.ready_at, s.instance_url
       FROM subscriptions s JOIN accounts a ON a.id=s.account_id
       WHERE s.status IN ('provisioning','ready','failed')`;
    const report = row => ({...row, instance_url: row.status === 'ready' ? safeInstanceUrl(row.instance_url) : null});
    if (id !== undefined) {
      const {rows:[row]} = await db.query(
        `SELECT r.*, p.completed_at AS provisioning_finished_at
         FROM (${projectReport} AND s.id=$1) r
         LEFT JOIN jobs p ON p.dedupe_key='provision:'||r.id`, [id]);
      if (!row) return error(res, 404, 'Subscription unavailable.');
      return res.json({subscription: report(row)});
    }
    const pageSize = 50;
    const {rows} = await db.query(
      `${projectReport}
       AND ($3 = '' OR strpos(lower(coalesce(s.company_name,a.company)), lower($3)) > 0 OR
         strpos(lower(CASE s.solution
           WHEN 'construction' THEN 'Odoo Construction'
           WHEN 'property' THEN 'Odoo Property Management'
           WHEN 'fund' THEN 'Odoo Fund Management'
           ELSE s.solution END), lower($3)) > 0)
       ORDER BY s.reviewed_at DESC NULLS LAST, s.id
       LIMIT $1 OFFSET $2`, [pageSize + 1, (Number(page) - 1) * pageSize, search.trim()]);
    res.json({
      subscriptions: rows.slice(0, pageSize).map(report),
      hasMore: rows.length > pageSize
    });
  };
}

export function storeInternalApp({ db, env = process.env }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Content-Type-Options', 'nosniff'); next(); });
  app.get('/api/internal/saas-subscriptions', saasReport(db, env));
  app.use((_req, res) => error(res, 404, 'Endpoint unavailable.'));
  app.use((failure, _req, res, _next) => {
    console.error('Store internal request failed', failure.code || failure.name);
    error(res, 500, 'Something went wrong. Try again.');
  });
  return app;
}

export function storeApp({ db, provider, env = process.env, billing = billingClient(env) }) {
  const preview = env.STORE_PREVIEW === 'true';
  const acceptingRequests = env.STORE_ACCEPT_REQUESTS === undefined
    ? !preview : env.STORE_ACCEPT_REQUESTS === 'true';
  const origin = new URL(env.STORE_ORIGIN || 'http://127.0.0.1:4173');
  const managed = provider?.managed === true;
  // Only the managed HMLAB API provisions (the construction pilot was retired, L4).
  const canApprove = row => managed && (!env.STORE_MANAGED_TEST_EMAIL || row.email === env.STORE_MANAGED_TEST_EMAIL);
  if (env.NODE_ENV === 'production' && origin.protocol !== 'https:') throw new Error('Set an HTTPS STORE_ORIGIN in production.');
  // STORE_SESSION_KEY (Secret odootec-store-session): sessions are stored as HMACs of their token, so a copy of
  // the database alone cannot be matched to a cookie. Without it they are stored as plain SHA-256 (older setups).
  const sessionKey = env.STORE_SESSION_KEY;
  if (sessionKey !== undefined && sessionKey !== '' && sessionKey.length < 32) throw new Error('STORE_SESSION_KEY must have 32 or more characters.');
  const sessionHash = token => sessionKey ? createHmac('sha256', sessionKey).update('session:' + token).digest('hex') : digest(token);
  const cookie = origin.protocol === 'https:' ? '__Host-odootec-store' : 'odootec-store';
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: origin.protocol === 'https:', path: '/' };
  const app = express();
  app.disable('x-powered-by');
  const trustProxy = trustProxySetting(env.STORE_TRUST_PROXY);
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options','nosniff');
    res.set('Referrer-Policy','strict-origin-when-cross-origin');
    res.set('X-Frame-Options','DENY');
    next();
  });
  if (env.STORE_CSP_REPORTS === 'true') {
    const { receive, flush } = createCspReportReceiver();
    setInterval(flush, 60_000).unref();
    app.post('/__csp-report', express.json({ type:'application/csp-report', limit:'8kb' }), receive);
  }
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method) &&
        (req.get('x-store-request') !== '1' || req.get('origin') && req.get('origin') !== origin.origin)) {
      return error(res, 403, 'Invalid request origin.');
    }
    next();
  }, express.json({ limit: '16kb' }));

  const authAttempts = new Map();
  function limitAuth(req, res, next) {
    const now = Date.now();
    for (const [key, record] of authAttempts) {
      if (record.until <= now) authAttempts.delete(key);
    }
    const key = req.ip;
    const record = authAttempts.get(key) || { count: 0, until: now + 60000 };
    if (record.count >= 12 || authAttempts.size >= 2000 && !authAttempts.has(key)) {
      return error(res, 429, 'Too many attempts. Try again in one minute.');
    }
    record.count++;
    authAttempts.set(key, record);
    next();
  }
  function sessionToken(req) {
    const value = req.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookie+'='))?.slice(cookie.length+1);
    return /^[\w-]{43}$/.test(value || '') ? sessionHash(value) : null;
  }
  async function account(req, res, next) {
    const key = sessionToken(req);
    if (key) {
      const { rows:[row] } = await db.query(
        `SELECT a.id,a.email,a.company,a.full_name,a.role,a.odoo_subdomain,s.mfa_verified_at IS NOT NULL AS mfa_verified,
           EXISTS (SELECT 1 FROM admin_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enabled
         FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.blocked_at IS NULL`, [key]);
      if (row) {
        const { mfa_verified, mfa_enabled, ...profile } = row;
        req.account = profile;
        // Kept off req.account, which /api/session returns to the browser as-is. Administrators always
        // need a verified second factor; customers only once they have turned it on.
        req.mfaVerified = mfa_verified;
        req.mfaPending = (profile.role === 'admin' || mfa_enabled) && !mfa_verified;
      }
    }
    next();
  }
  // A session exists; its second factor may still be pending (only the MFA routes accept this).
  function sessionOnly(req, res, next) {
    if (!req.account) return error(res, 401, 'Sign in to continue.');
    next();
  }
  function signedIn(req, res, next) {
    if (!req.account) return error(res, 401, 'Sign in to continue.');
    if (req.mfaPending) return res.status(403).json({ error:'Verify your sign-in code to continue.', mfa:'required' });
    next();
  }
  function admin(req, res, next) {
    if (req.account?.role !== 'admin') return error(res, 403, 'Administrator access is required.');
    // Every admin API needs a session verified with an authenticator or recovery code (finding H2).
    if (!req.mfaVerified) return res.status(403).json({ error:'Verify your sign-in code to continue.', mfa:'required' });
    next();
  }
  async function signIn(req, res, id) {
    const token = newToken();
    await transaction(db, async client => {
      const existing = sessionToken(req);
      if (existing) await client.query('DELETE FROM sessions WHERE token_hash=$1', [existing]);
      await client.query('DELETE FROM sessions WHERE account_id=$1 AND expires_at<=now()', [id]);
      await client.query('INSERT INTO sessions(token_hash,account_id) VALUES ($1,$2)', [sessionHash(token),id]);
      await client.query('UPDATE accounts SET previous_sign_in_at=last_sign_in_at,last_sign_in_at=now() WHERE id=$1', [id]);
    });
    res.cookie(cookie, token, { ...cookieOptions, maxAge: 12 * 3600000 });
  }

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1 FROM subscriptions LIMIT 1');
    res.json({ ok:true });
  });
  const { mfaStatus, confirmCode } = registerMfa(app, { db, env, account, sessionOnly, signedIn, limitAuth, sessionKey: sessionToken });
  registerAdminTeam(app, { db, account, admin, limitAuth, confirmCode, signIn });
  registerPricing(app, { billing, account, admin });
  app.get('/api/session', account, async (req, res) => {
    const mfa = await mfaStatus(req);
    res.json({ account: req.account || null, preview, acceptingRequests, ...(mfa && {mfa}),
      ...(managed && {odooDomain:env.STORE_ODOO_DOMAIN || 'dev.odootec.com'}) });
  });
  // Profile: the signed-in account's own details. Email and role are read-only here.
  app.get('/api/profile', account, signedIn, async (req, res) => {
    const { rows:[row] } = await db.query(
      'SELECT email,full_name,company,role,created_at,previous_sign_in_at FROM accounts WHERE id=$1', [req.account.id]);
    res.json({ profile:{ email:row.email, fullName:row.full_name, company:row.company, role:row.role,
      createdAt:row.created_at, previousSignInAt:row.previous_sign_in_at }, mfa:await mfaStatus(req) });
  });
  app.patch('/api/profile', account, signedIn, async (req, res) => {
    const { fullName, company } = req.body || {};
    if (typeof fullName !== 'string' || typeof company !== 'string') return error(res,422,'Enter your full name and company.');
    const name = fullName.trim(), organization = company.trim();
    if (name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return error(res,422,'Enter a full name of up to 100 characters.');
    if (organization.length < 2 || organization.length > 100 || /[\u0000-\u001f\u007f]/.test(organization))
      return error(res,422,'Enter a company name of 2–100 characters.');
    const { rows:[row] } = await db.query('UPDATE accounts SET full_name=$2,company=$3 WHERE id=$1 RETURNING full_name,company',
      [req.account.id,name || null,organization]);
    res.json({ profile:{ fullName:row.full_name, company:row.company } });
  });
  function openForRequests(_req, res, next) {
    if (!acceptingRequests) return error(res,503,'Subscription requests are currently closed.');
    next();
  }
  async function addressAvailable(label) {
    const reserved = await db.query(
      "SELECT 1 FROM subscriptions WHERE odoo_subdomain=$1 AND status IN ('provisioning','ready','failed') LIMIT 1", [label]);
    return !reserved.rowCount && await provider.addressAvailable(label);
  }
  app.get('/api/odoo-address', openForRequests, limitAuth, async (req,res) => {
    if (!managed || !validSubdomain(req.query.name)) return res.json({available:false});
    try { res.json({available:await addressAvailable(req.query.name)}); }
    catch { error(res,503,'Could not check this address. Try again shortly.'); }
  });
  app.post('/api/accounts', openForRequests, limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const company = typeof req.body?.company === 'string' ? req.body.company.trim() : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (fullName.length > 100) return error(res,422,'Enter a full name of up to 100 characters.');
    const password = req.body?.password;
    const subdomain = managed ? req.body?.odooSubdomain ?? null : null;
    if (subdomain !== null && !validSubdomain(subdomain))
      return error(res,422,'Choose an Odoo address with 3–30 lowercase letters, digits, or hyphens.');
    if (subdomain !== null) {
      try {
        if (!await addressAvailable(subdomain)) return error(res,409,'This Odoo address is unavailable. Choose another.');
      } catch { return error(res,503,'Could not check this address. Try again shortly.'); }
    }
    if (!validEmail(email) || company.length < 2 || company.length > 100 || !validPassword(password)) {
      return error(res, 422, 'Enter a company, a valid email, and a password of 12–128 characters.');
    }
    // L5: the same work and the same answer whether or not the email has an account. The
    // account is created only from the emailed link, with the details submitted here, so a
    // stranger can neither learn that an email is registered nor pre-claim someone's account.
    const passwordHash = await hashPassword(password);
    const token = newToken(), key = digest(token);
    await transaction(db, async client => {
      // One request per address at a time, so concurrent requests cannot pass the cap together.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_store.signup:' || $1))", [email]);
      await client.query('DELETE FROM pending_signups WHERE expires_at<=now()');
      const existing = await client.query('SELECT 1 FROM accounts WHERE email=$1', [email]);
      if (existing.rowCount) {
        // At most one notice per address per hour.
        await enqueue(client,'exists','exists:'+digest(email+':'+new Date().toISOString().slice(0,13)),{ email });
      } else if ((await client.query("SELECT count(*)::int AS n FROM pending_signups WHERE email=$1 AND expires_at>now()+interval '23 hours'",
          [email])).rows[0].n < SIGNUP_MAILS_PER_HOUR) {
        // Links last 24 hours, so a link expiring after now+23h was sent within the last hour.
        await client.query(
          'INSERT INTO pending_signups(token_hash,email,company,full_name,odoo_subdomain,password_hash) VALUES ($1,$2,$3,$4,$5,$6)',
          [key,email,company,fullName || null,subdomain,passwordHash]);
        await enqueue(client,'verify','verify:'+key,{ email, token });
      } else {
        // Capped: no new mail, but the latest request's details replace the waiting ones, so three requests from
        // someone else cannot lock the address owner out for the hour. Each link still needs its mailbox and the
        // newest requester's password (as in the Demos portal, security audit run 8).
        await client.query('UPDATE pending_signups SET company=$2,full_name=$3,odoo_subdomain=$4,password_hash=$5 WHERE email=$1 AND expires_at>now()',
          [email,company,fullName || null,subdomain,passwordHash]);
      }
    });
    res.status(202).json({ status:'verify' });
  });
  app.post('/api/accounts/verify', openForRequests, limitAuth, async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) return error(res, 422, 'Open the verification link from your email.');
    // The link alone only proves the mailbox. Whoever opens it must also know the password chosen at sign-up,
    // so a stranger who signed up with someone else's address cannot have that person activate an account whose
    // password the stranger knows (security audit run 5). A wrong password leaves the link usable.
    const password = req.body?.password;
    if (typeof password !== 'string' || !password) return error(res, 422, 'Enter the password you chose when you created the account.');
    const { rows:[candidate] } = await db.query(
      'SELECT password_hash FROM pending_signups WHERE token_hash=$1 AND expires_at>now()', [digest(token)]);
    if (!candidate) return error(res, 410, 'This verification link is expired or has already been used. Create your account again.');
    if (!await checkPassword(password, candidate.password_hash))
      return error(res, 401, 'This is not the password chosen for this account request. Try again, or create your account again.');
    const created = await transaction(db, async client => {
      const { rows:[pending] } = await client.query(
        'DELETE FROM pending_signups WHERE token_hash=$1 AND password_hash=$2 AND expires_at>now() RETURNING *', [digest(token), candidate.password_hash]);
      if (!pending) return 'expired';
      const { rows:[row] } = await client.query(
        "INSERT INTO accounts(email,company,password_hash,odoo_subdomain,full_name) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING RETURNING id,email,company,role",
        [pending.email,pending.company,pending.password_hash,pending.odoo_subdomain,pending.full_name]);
      await client.query('DELETE FROM pending_signups WHERE email=$1', [pending.email]);
      return row || 'exists';
    });
    if (created === 'expired') return error(res, 410, 'This verification link is expired or has already been used. Create your account again.');
    if (created === 'exists') return error(res, 409, 'This email already has an account. Sign in or reset your password.');
    await signIn(req, res, created.id);
    res.status(201).json({ account:created });
  });
  app.post('/api/session', limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const { rows } = await db.query(
      'SELECT id,email,company,role,blocked_at IS NOT NULL AS blocked,password_hash,login_locked_until>now() AS locked FROM accounts WHERE email=$1', [email]);
    const user = rows[0];
    // Always hash, so timing does not reveal whether the email exists.
    const valid = await checkPassword(req.body?.password, user?.password_hash);
    // Per-account limit (finding M2): ten failures in a row lock sign-in for that account for 15 minutes.
    if (user?.locked) return error(res, 429, 'Too many failed sign-ins for this account. Try again in '+LOGIN_LOCK_MINUTES+' minutes or reset your password.');
    if (!valid) {
      if (user) await db.query(`UPDATE accounts SET
          failed_logins=CASE WHEN failed_logins+1>=$2 THEN 0 ELSE failed_logins+1 END,
          login_locked_until=CASE WHEN failed_logins+1>=$2 THEN now()+make_interval(mins=>$3) ELSE login_locked_until END
        WHERE id=$1`, [user.id, LOGIN_FAILURE_LIMIT, LOGIN_LOCK_MINUTES]);
      return error(res, 401, 'Email or password is incorrect.');
    }
    await db.query('UPDATE accounts SET failed_logins=0,login_locked_until=NULL WHERE id=$1 AND (failed_logins>0 OR login_locked_until IS NOT NULL)', [user.id]);
    // Only the right password learns that an administrator blocked the account.
    if (user.blocked) return error(res, 403, 'This account is blocked. Contact OdooTec support.', { status:'blocked' });
    await signIn(req, res, user.id);
    const { password_hash, locked, blocked, ...profile } = user;
    // With an authenticator on (always for administrators), the session must verify a code next.
    const { rowCount:enrolled } = await db.query('SELECT 1 FROM admin_mfa WHERE account_id=$1 AND enabled_at IS NOT NULL', [user.id]);
    res.json({ account:profile, ...((user.role === 'admin' || enrolled) && { mfa:'required' }) });
  });
  app.delete('/api/session', async (req, res) => {
    const key = sessionToken(req);
    if (key) await db.query('DELETE FROM sessions WHERE token_hash=$1', [key]);
    res.clearCookie(cookie, cookieOptions).sendStatus(204);
  });
  app.post('/api/password/request', openForRequests, limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const { rows } = await db.query('SELECT id FROM accounts WHERE email=$1 AND blocked_at IS NULL', [email]);
    if (rows.length) await sendPasswordReset(rows[0].id, email);
    res.sendStatus(202);
  });
  // The customer chooses the new password from the emailed link; nobody else ever sees it.
  // Returns false when the account already had RESET_MAILS_PER_HOUR reset mails in the last hour (no mail sent).
  async function sendPasswordReset(accountId, email) {
    const token = newToken();
    const key = digest(token);
    return transaction(db, async client => {
      // One request per account at a time, so concurrent requests cannot pass the cap together.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_store.password_reset:' || $1))", [accountId]);
      await client.query("DELETE FROM password_resets WHERE created_at<=now()-interval '1 day'");
      const { rows:[sent] } = await client.query(
        "SELECT count(*)::int AS n FROM password_resets WHERE account_id=$1 AND created_at>now()-interval '1 hour'", [accountId]);
      if (sent.n >= RESET_MAILS_PER_HOUR) return false;
      await client.query('INSERT INTO password_resets(token_hash,account_id) VALUES ($1,$2)', [key,accountId]);
      await enqueue(client,'reset','reset:'+key,{ email, token });
      return true;
    });
  }
  app.post('/api/password/reset', limitAuth, async (req, res) => {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token) || !validPassword(password)) {
      return error(res, 422, 'Enter a valid reset link and a password of 12–128 characters.');
    }
    const hash = await hashPassword(password);
    const changed = await transaction(db, async client => {
      const key = digest(token);
      const candidate = await client.query('SELECT account_id FROM password_resets WHERE token_hash=$1 AND expires_at>now()', [key]);
      if (!candidate.rows.length) return false;
      const id = candidate.rows[0].account_id;
      await client.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [id]);
      const consumed = await client.query('DELETE FROM password_resets WHERE token_hash=$1 AND expires_at>now() RETURNING account_id', [key]);
      if (!consumed.rows.length) return false;
      await client.query('UPDATE accounts SET password_hash=$1,failed_logins=0,login_locked_until=NULL WHERE id=$2', [hash,id]);
      await client.query('DELETE FROM password_resets WHERE account_id=$1', [id]);
      await client.query('DELETE FROM sessions WHERE account_id=$1', [id]);
      return true;
    });
    if (!changed) return error(res, 410, 'This reset link is expired or has already been used.');
    res.clearCookie(cookie, cookieOptions).sendStatus(204);
  });

  app.get('/api/subscriptions', account, signedIn, async (req, res) => {
    const { rows } = await db.query('SELECT '+projection+', CASE WHEN ready_at IS NOT NULL THEN restore_monthly_usd_cents END AS restore_monthly_usd_cents, '+licenceColumns+
      ' FROM subscriptions s LEFT JOIN licence_checks lc ON lc.subscription_id=s.id WHERE account_id=$1 AND deleted_at IS NULL ORDER BY requested_at DESC', [req.account.id]);
    res.json({ subscriptions:rows.map(licence) });
  });
  app.get('/api/subscriptions/:id/lifecycle', account, signedIn, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const {rows:[row]} = await db.query('SELECT status,instance_id FROM subscriptions WHERE id=$1 AND account_id=$2 AND deleted_at IS NULL',
      [req.params.id,req.account.id]);
    if (!row) return error(res,404,'Subscription unavailable.');
    if (row.status !== 'ready' || row.instance_id !== 'managed-'+req.params.id || !provider?.lifecycle)
      return res.json({subscriptionId:req.params.id,lifecycle:null});
    try {
      const {suspended,expired,ready} = await provider.lifecycle(row.instance_id);
      res.json({subscriptionId:req.params.id,lifecycle:{suspended,expired,ready}});
    } catch { error(res,502,'Subscription status is temporarily unavailable.'); }
  });
  app.post('/api/subscriptions', openForRequests, account, signedIn, limitAuth, async (req, res) => {
    const { solution, term, seats } = req.body || {};
    const requestedCompany = managed ? req.body?.companyName : undefined;
    const companyName = typeof requestedCompany === 'string' ? requestedCompany.trim() : null;
    if (requestedCompany !== undefined && (!companyName || companyName.length < 2 || companyName.length > 100))
      return error(res,422,'Enter a company name of 2–100 characters.');
    const subdomain = managed ? req.body?.odooSubdomain ?? req.account.odoo_subdomain ?? null : null;
    if (subdomain !== null && !validSubdomain(subdomain))
      return error(res,422,'Choose an Odoo address with 3–30 lowercase letters, digits, or hyphens.');
    if (subdomain !== null) {
      try {
        if (!await addressAvailable(subdomain)) return error(res,409,'This Odoo address is unavailable. Choose another.');
      } catch { return error(res,503,'Could not check this address. Try again shortly.'); }
    }
    if (!solutions.has(solution) || !terms.has(term) || !Number.isInteger(seats) || seats < 1 || seats > 1000) {
      return error(res, 422, 'Choose a solution, a supported term, and 1–1000 users.');
    }
    const subscription = await transaction(db, async client => {
      const { rows:[row] } = await client.query(
        'INSERT INTO subscriptions(account_id,solution,term,seats,odoo_subdomain,company_name) VALUES ($1,$2,$3,$4,$5,$6) RETURNING '+projection,
        [req.account.id,solution,term,seats,subdomain,companyName]);
      await enqueue(client,'received','received:'+row.id,{ subscriptionId:row.id });
      return row;
    });
    res.status(201).json({ subscription });
  });
  app.get('/api/subscriptions/:id/details', account, signedIn, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const { rows:[row] } = await db.query('SELECT instance_id,status FROM subscriptions WHERE id=$1 AND account_id=$2 AND deleted_at IS NULL',
      [req.params.id,req.account.id]);
    if (!row) return error(res,404,'Subscription unavailable.');
    if (row.status !== 'ready' || !row.instance_id || !provider) return res.json({ details:null });
    try {
      const data = await provider.details(row.instance_id);
      const availability = data?.monitoring?.availability;
      const readiness = data?.monitoring?.readiness;
      const completedAt = data?.backup?.completedAt;
      res.json({ details: {
        monitoring: {
          status: typeof data?.monitoring?.status === 'string' ? data.monitoring.status.slice(0, 80) : null,
          availability: Number.isFinite(availability) && availability >= 0 && availability <= 100 ? availability : null,
          readiness: Number.isFinite(readiness?.coverage) && readiness.coverage > 0 && readiness.coverage <= 1 &&
            Number.isFinite(readiness.observedPercent) && readiness.observedPercent >= 0 && readiness.observedPercent <= 100
            ? {coverage:readiness.coverage, observedPercent:readiness.observedPercent} : null,
          metrics: customerMetrics(data?.monitoring?.metrics)
        },
        backup: { completedAt: typeof completedAt === 'string' && Number.isFinite(Date.parse(completedAt)) ? new Date(completedAt).toISOString() : null },
        logs: Array.isArray(data?.logs) ? data.logs.slice(0, 20).filter(entry =>
          ['DEBUG','INFO','WARNING','ERROR','CRITICAL'].includes(entry?.level) && typeof entry.message === 'string'
        ).map(({level,message}) => ({level,message:message.slice(0, 2000)})) : []
      } });
    } catch { error(res,502,'Instance details are temporarily unavailable.'); }
  });
  app.post('/api/subscriptions/:id/access', account, signedIn, limitAuth, async (req,res) => {
    if (!uuid.test(req.params.id) || !provider?.access) return error(res,404,'Tenant access unavailable.');
    const {rows:[order]} = await db.query(
      "SELECT id,account_id,instance_id,instance_url,ready_at,access_reset_at FROM subscriptions WHERE id=$1 AND account_id=$2 AND status='ready'",
      [req.params.id,req.account.id]);
    if (!order) return error(res,404,'Tenant access unavailable.');
    if (!validTenantAccess(env.STORE_TENANT_ACCESS_KEY,order,req.body?.token)) {
      return error(res,403,'Open the access link from your ready email. The link is valid for 24 hours.');
    }
    try {
      const access = await provider.access(order.instance_id);
      if (access?.login !== req.account.email || typeof access.password !== 'string' ||
          !/^[\w-]{43}$/.test(access.password)) return error(res,502,'Tenant access is temporarily unavailable.');
      res.json({login:access.login,password:access.password,url:order.instance_url});
    } catch { error(res,502,'Tenant access is temporarily unavailable.'); }
  });
  // The internal report normally runs only on the internal listener (storeInternalApp).
  // STORE_INTERNAL_PUBLIC=true keeps it here too while callers move to the in-cluster URL.
  if (env.STORE_INTERNAL_PUBLIC === 'true') app.get('/api/internal/saas-subscriptions', saasReport(db, env));
  // Email delivery health for the admin banner: emails still retrying after a failure, and emails
  // the worker gave up on in the last 24 hours. Error texts hold codes only (failureSummary).
  async function mailHealth() {
    const { rows:[row] } = await db.query(
      `SELECT count(*) FILTER (WHERE completed_at IS NULL)::int AS retrying,
         count(*) FILTER (WHERE completed_at > now()-interval '24 hours')::int AS failed,
         (array_agg(error ORDER BY coalesce(completed_at,now()) DESC))[1] AS last_error
       FROM jobs WHERE kind=ANY($1) AND error IS NOT NULL`, [mailKinds]);
    return { retrying:row.retrying, failed:row.failed, lastError:row.retrying || row.failed ? row.last_error : null };
  }
  registerProvisioningSteps(app, { db, provider, account, admin, error, uuid, transaction });
  app.get('/api/admin/requests', account, admin, async (_req, res) => {
    const { rows } = await db.query(
      `SELECT s.*,coalesce(s.company_name,a.company) AS company,a.email,
         p.completed_at AS provisioning_finished_at,
         p.error IS NOT NULL AS provisioning_error,
         CASE WHEN n.completed_at IS NOT NULL AND n.error IS NULL THEN n.completed_at END AS access_email_sent_at,
         CASE WHEN n.error IS NULL THEN NULL WHEN n.completed_at IS NULL THEN 'retrying' ELSE 'failed' END AS access_email_error,
         ${licenceColumns}
       FROM subscriptions s JOIN accounts a ON a.id=s.account_id
       LEFT JOIN licence_checks lc ON lc.subscription_id=s.id
       LEFT JOIN jobs p ON p.dedupe_key='provision:'||s.id
       LEFT JOIN jobs n ON n.dedupe_key='ready:'||s.id
       WHERE s.deleted_at IS NULL
       ORDER BY s.requested_at DESC LIMIT 100`);
    const approvalAvailable = acceptingRequests && Boolean(provider?.resolveTemplate);
    res.json({ requests:rows.map(row=>({...licence(row),approvalAvailable:approvalAvailable && canApprove(row)})), mail:await mailHealth() });
  });
  app.get('/api/admin/resources', account, admin, async (_req,res) => {
    if (!provider?.resources) return error(res,503,'Instance resource monitoring is unavailable.');
    try {
      const {instances,checkedAt,partial} = await provider.resources();
      const {rows} = await db.query(`
        SELECT s.id,s.account_id,s.solution,s.instance_url,coalesce(nullif(btrim(s.company_name),''),a.company) AS company
        FROM subscriptions s JOIN accounts a ON a.id=s.account_id
        WHERE s.status='ready' AND s.instance_id='managed-'||s.id AND s.id=ANY($1::uuid[])`,
      [instances.map(instance=>instance.id)]);
      const byId = new Map(rows.map(row=>[row.id,row]));
      res.json({checkedAt,partial,instances:instances.flatMap(instance=>{
        const row = byId.get(instance.id);
        return row ? [{...instance,...row,instance_url:safeInstanceUrl(row.instance_url)}] : [];
      })});
    } catch {
      error(res,502,'Instance resource monitoring is temporarily unavailable.');
    }
  });
  // Shared PostgreSQL servers for SaaS clients (portal saas-shared-database.mjs report). A client database's
  // environment is the portal's slug of the subscription id (saas-<first 25 hex>), a Staging copy adds -stg-<hash>.
  app.get('/api/admin/shared-databases', account, admin, async (_req,res) => {
    if (!provider?.sharedDatabases) return error(res,503,'Shared database monitoring is unavailable.');
    let report;
    try { report = await provider.sharedDatabases(); }
    catch (failure) {
      if (failure.status===404) return error(res,404,'Shared SaaS databases are not enabled.');
      return error(res,502,'Shared database monitoring is temporarily unavailable.');
    }
    const {rows} = await db.query(`
      SELECT s.id,s.account_id,s.seats,s.instance_url,coalesce(nullif(btrim(s.company_name),''),a.company) AS company
      FROM subscriptions s JOIN accounts a ON a.id=s.account_id
      WHERE s.deleted_at IS NULL AND s.instance_id='managed-'||s.id`);
    const bySlug = new Map(rows.map(row=>['saas-'+row.id.replaceAll('-','').slice(0,25),row]));
    const servers = (Array.isArray(report?.servers) ? report.servers : []).map(server=>({...server,
      databases:(Array.isArray(server.databases) ? server.databases : []).map(item=>{
        const match=/^(saas-[0-9a-f]{25})(?:-stg-[0-9a-f]{12})?$/.exec(item.environment || '');
        const row=match && bySlug.get(match[1]);
        return {...item,staging:Boolean(match && item.environment!==match[1]),
          ...(row && {subscriptionId:row.id,accountId:row.account_id,company:row.company,seats:row.seats,instanceUrl:safeInstanceUrl(row.instance_url)})};
      })}));
    res.json({settings:report?.settings ?? null,metrics:report?.metrics===true,plans:Array.isArray(report?.plans) ? report.plans : [],servers,
      checkedAt:new Date().toISOString()});
  });
  app.get('/api/admin/customers', account, admin, async (req,res) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0,120) : '';
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return error(res,422,'Choose a valid page.');
    const status = req.query.status ?? 'all';
    if (!['all','ready','review','provisioning','failed','declined','retired','deleted','licence'].includes(status))
      return error(res,422,'Choose a valid subscription status.');
    const {rows} = await db.query(`
      SELECT a.id,a.company,a.email,a.full_name,a.blocked_at,linked.subscriptions,linked.companies,linked.instances
      FROM accounts a
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS subscriptions,
          array_agg(DISTINCT company ORDER BY company) AS companies,
          json_agg(json_build_object('id',id,'company',company,'status',status,'seats',seats,
            'activeUsers',active_users,'expiresAt',expires_at,'licence',licence) ORDER BY company,requested_at DESC,id) AS instances
        FROM (
          SELECT s.id,coalesce(nullif(btrim(s.company_name),''),a.company) AS company,
            CASE WHEN s.deleted_at IS NOT NULL THEN 'deleted' ELSE s.status END AS status,s.requested_at,s.seats,
            CASE WHEN s.status='ready' AND s.deleted_at IS NULL THEN lc.active_users END AS active_users,
            CASE WHEN s.status='ready' AND s.deleted_at IS NULL THEN lc.expires_at END AS expires_at,
            (SELECT json_agg(json_build_object('reason',v.reason,'state',v.state,'deadline',v.deadline) ORDER BY v.reason)
              FROM licence_violations v WHERE v.subscription_id=s.id AND v.state<>'cleared') AS licence
          FROM subscriptions s LEFT JOIN licence_checks lc ON lc.subscription_id=s.id WHERE s.account_id=a.id AND CASE
            WHEN $3='deleted' THEN s.deleted_at IS NOT NULL
            -- Licence issues: over the user limit, expiring within 14 days or expired, or an open/suspended violation.
            WHEN $3='licence' THEN s.deleted_at IS NULL AND s.status='ready' AND (lc.active_users>s.seats
              OR lc.expires_at<now()+interval '14 days' OR EXISTS (SELECT 1 FROM licence_violations v WHERE v.subscription_id=s.id AND v.state<>'cleared'))
            ELSE deleted_at IS NULL AND ($3='all' OR status=$3) END
        ) shown
      ) linked
      WHERE a.role='customer' AND ($3='all' OR linked.subscriptions>0)
        AND ($1='' OR strpos(lower(a.full_name),lower($1))>0 OR strpos(lower(a.email),lower($1))>0
          OR ($3='all' AND strpos(lower(a.company),lower($1))>0) OR EXISTS (
            SELECT 1 FROM unnest(linked.companies) AS company WHERE strpos(lower(company),lower($1))>0))
      ORDER BY lower(coalesce(a.full_name,a.company)),a.id LIMIT 51 OFFSET $2`, [search,(page-1)*50,status]);
    res.json({customers:rows.slice(0,50),hasMore:rows.length>50});
  });
  app.get('/api/admin/customers/:id', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Customer unavailable.');
    const {rows:[customer]} = await db.query("SELECT id,company,email,full_name,blocked_at FROM accounts WHERE id=$1 AND role='customer'",[req.params.id]);
    if (!customer) return error(res,404,'Customer unavailable.');
    // Deleted subscriptions appear only when opened from the Deleted filter (?deleted=1).
    const {rows} = await db.query('SELECT '+projection+', '+licenceColumns+' FROM subscriptions s LEFT JOIN licence_checks lc ON lc.subscription_id=s.id'+
      ' WHERE account_id=$1 AND (deleted_at IS NULL OR $2) ORDER BY requested_at DESC,id', [customer.id,req.query.deleted==='1']);
    res.json({customer,subscriptions:rows.map(licence)});
  });
  app.patch('/api/admin/customers/:id', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Customer unavailable.');
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : null;
    if (fullName === null || fullName.length > 100) return error(res,422,'Enter a full name of up to 100 characters.');
    const {rows:[customer]} = await db.query(
      "UPDATE accounts SET full_name=$2 WHERE id=$1 AND role='customer' RETURNING full_name",
      [req.params.id,fullName || null]);
    if (!customer) return error(res,404,'Customer unavailable.');
    res.json({customer});
  });
  // Administrators send the customer the same reset link as Forgot password.
  app.post('/api/admin/customers/:id/password-reset', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Customer unavailable.');
    const {rows:[customer]} = await db.query("SELECT id,email,blocked_at FROM accounts WHERE id=$1 AND role='customer'",[req.params.id]);
    if (!customer) return error(res,404,'Customer unavailable.');
    if (customer.blocked_at) return error(res,409,'This customer is blocked. Allow sign-in first.');
    if (!await sendPasswordReset(customer.id, customer.email))
      return error(res,429,'This customer already got '+RESET_MAILS_PER_HOUR+' reset links in the last hour. Try again later.');
    res.json({email:customer.email});
  });
  // Block or allow sign-in for a customer account. Blocking signs the customer out everywhere and voids their
  // reset links; their subscriptions and Odoo instances are not touched.
  app.post('/api/admin/customers/:id/access', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Customer unavailable.');
    const blocked = req.body?.blocked;
    if (typeof blocked !== 'boolean') return error(res,422,'Choose whether to block this customer.');
    const customer = await transaction(db, async client => {
      const {rows:[row]} = await client.query(
        `UPDATE accounts SET blocked_at=CASE WHEN $2 THEN coalesce(blocked_at,now()) END,blocked_by=CASE WHEN $2 THEN coalesce(blocked_by,$3::uuid) END
         WHERE id=$1 AND role='customer' RETURNING id,email,blocked_at`, [req.params.id, blocked, req.account.id]);
      if (row && blocked) {
        await client.query('DELETE FROM sessions WHERE account_id=$1', [row.id]);
        await client.query('DELETE FROM password_resets WHERE account_id=$1', [row.id]);
      }
      return row;
    });
    if (!customer) return error(res,404,'Customer unavailable.');
    console.log(JSON.stringify({ event:'store.customer.'+(blocked ? 'blocked' : 'allowed'), customer:customer.id, by:req.account.id }));
    res.json({customer});
  });
  for (const method of ['get','post']) {
    app[method]('/api/admin/sizing-defaults',account,admin,async(req,res)=>{
      if (!provider?.sizingDefaults) return error(res,404,'Managed SaaS provisioning is unavailable.');
      await sendSizing(req,res,input=>provider.sizingDefaults(input));
    });
    app[method]('/api/admin/subscriptions/:id/sizing',account,admin,async(req,res)=>{
      if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
      const {rows:[row]}=await db.query('SELECT status,instance_id FROM subscriptions WHERE id=$1',[req.params.id]);
      if (!row || row.status!=='ready' || row.instance_id!=='managed-'+req.params.id || !provider?.sizing)
        return error(res,404,'This subscription has no active managed HMLAB deployment.');
      await sendSizing(req,res,input=>provider.sizing(row.instance_id,input));
    });
  }
  // Where the subscription's PostgreSQL database is (a shared server or its own), and Move to own database: the portal
  // moves it in the next nightly window, 00:00-02:00 Saudi time (docs/SAAS-SHARED-DATABASE.md).
  app.get('/api/admin/subscriptions/:id/database',account,admin,async(req,res)=>{
    const row=await managedReady(req.params.id);
    if (!row || !provider?.database) return error(res,404,'This subscription has no active managed HMLAB deployment.');
    await sendDatabase(res,()=>provider.database(row.instance_id));
  });
  app.post('/api/admin/subscriptions/:id/database',account,admin,async(req,res)=>{
    if (req.body?.action!=='move-own') return error(res,422,'Choose Move to own database.');
    const row=await managedReady(req.params.id);
    if (!row || !provider?.database) return error(res,404,'This subscription has no active managed HMLAB deployment.');
    await sendDatabase(res,()=>provider.database(row.instance_id,{reason:'admin'}),202);
  });
  // Included users. Above 15 a client on a shared database server moves to its own in the next nightly window.
  app.post('/api/admin/subscriptions/:id/seats',account,admin,async(req,res)=>{
    const seats=req.body?.seats;
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    if (!Number.isInteger(seats) || seats<1 || seats>1000) return error(res,422,'Enter between 1 and 1000 included users.');
    const {rows:[row]}=await db.query(`UPDATE subscriptions SET seats=$2 WHERE id=$1 AND deleted_at IS NULL
      AND status IN ('review','provisioning','ready','failed') RETURNING id,status,instance_id,seats`,[req.params.id,seats]);
    if (!row) return error(res,404,'Subscription unavailable.');
    let database=null, moveError=null;
    if (seats>15 && row.status==='ready' && row.instance_id==='managed-'+row.id && provider?.database) {
      try { database=await provider.database(row.instance_id,{reason:'seats',seats}); }
      catch (failure) { moveError=[409].includes(failure.status) && failure.detail || 'The move to an own database could not be scheduled. Use Move to own database in Resources.'; }
    }
    res.json({seats:row.seats,database,moveError});
  });
  async function managedReady(id) {
    if (!uuid.test(id)) return null;
    const {rows:[row]}=await db.query('SELECT status,instance_id FROM subscriptions WHERE id=$1',[id]);
    return row && row.status==='ready' && row.instance_id==='managed-'+id ? row : null;
  }
  async function sendDatabase(res,operation,status=200) {
    try { res.status(status).json(await operation()); }
    catch (failure) {
      if ([404,409,422].includes(failure.status)) return error(res,failure.status,failure.detail || 'The database move could not be scheduled.');
      error(res,502,'Database placement is temporarily unavailable.');
    }
  }
  async function sendSizing(req,res,operation) {
    try { res.json(await operation(req.method==='POST'?req.body ?? {}:undefined)); }
    catch (failure) {
      if ([400,404,409,422].includes(failure.status))
        return error(res,failure.status,failure.detail || 'Resource settings could not be saved.');
      error(res,502,'Resource settings are temporarily unavailable.');
    }
  }
  async function adminLifecycle(req,res,action) {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const {rows:[row]} = await db.query('SELECT status,instance_id FROM subscriptions WHERE id=$1',[req.params.id]);
    if (!row) return error(res,404,'Subscription unavailable.');
    if (row.status !== 'ready' || row.instance_id !== 'managed-'+req.params.id || !provider?.lifecycle) {
      if (action) return error(res,409,'Lifecycle actions require a provisioned HMLAB subscription.');
      return res.json({lifecycle:null});
    }
    try {
      const lifecycle = await provider.lifecycle(row.instance_id,action);
      // Resuming lifts a licence suspension; a breach that persists starts a new warning and grace period.
      if (action === 'resume') await clearLicenceSuspension(db,req.params.id);
      res.status(action ? 202 : 200).json({lifecycle});
    } catch (failure) {
      if (failure.status === 409) return error(res,409,failure.detail || 'The subscription is busy. Try again shortly.');
      error(res,502,'HMLAB could not complete the subscription request.');
    }
  }
  // Odoo password reset: HMLAB sets a new random password on the customer's Odoo login, then the
  // customer gets a new 24-hour access link by email. Administrators never see the password.
  app.post('/api/admin/subscriptions/:id/odoo-password', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const {rows:[row]} = await db.query(
      "SELECT s.status,s.instance_id,s.deleted_at,a.email FROM subscriptions s JOIN accounts a ON a.id=s.account_id WHERE s.id=$1",[req.params.id]);
    if (!row) return error(res,404,'Subscription unavailable.');
    if (row.status!=='ready' || row.deleted_at || row.instance_id!=='managed-'+req.params.id || !provider?.password)
      return error(res,409,'Odoo password reset requires a provisioned HMLAB subscription.');
    try {
      const result = await provider.password(row.instance_id);
      if (typeof result?.login !== 'string') throw Error('Invalid password reset reply.');
    } catch (failure) {
      if ([404,409].includes(failure.status)) return error(res,409,failure.detail || 'The Odoo password could not be reset now.');
      return error(res,502,failure.detail || 'HMLAB could not reset the Odoo password.');
    }
    await transaction(db, async client => {
      const {rows:[order]} = await client.query(
        "UPDATE subscriptions SET access_reset_at=now() WHERE id=$1 RETURNING access_reset_at",[req.params.id]);
      await enqueue(client,'odoo-access','odoo-access:'+req.params.id+':'+order.access_reset_at.toISOString(),
        {subscriptionId:req.params.id,resetAt:order.access_reset_at.toISOString()});
    });
    res.json({email:row.email});
  });
  app.get('/api/admin/subscriptions/:id/lifecycle', account, admin, (req,res) => adminLifecycle(req,res));
  app.post('/api/admin/subscriptions/:id/lifecycle', account, admin, async (req,res) => {
    const {action} = req.body || {};
    if (!['suspend','resume'].includes(action)) return error(res,422,'Choose Suspend or Resume.');
    await adminLifecycle(req,res,action);
  });
  // Licence override: give the customer more time before the automatic suspension.
  app.post('/api/admin/subscriptions/:id/licence', account, admin, async (req,res) => {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const days = req.body?.days;
    if (req.body?.action !== 'extend' || !Number.isInteger(days) || days < 1 || days > 90)
      return error(res,422,'Choose an extension of 1–90 days.');
    const violations = await extendGrace(db,req.params.id,req.account.id,days);
    if (!violations.length) return error(res,409,'This subscription has no open licence warning.');
    res.json({violations});
  });
  for (const section of ['backups','logs','usage']) {
    app.get('/api/admin/subscriptions/:id/'+section,account,admin,async(req,res)=>{
      if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
      const {rows:[row]}=await db.query('SELECT status,instance_id FROM subscriptions WHERE id=$1',[req.params.id]);
      if (!row || row.instance_id!=='managed-'+req.params.id || !['ready','retired'].includes(row.status) || !provider?.[section])
        return error(res,404,'This subscription has no managed HMLAB deployment.');
      try {
        const hours=req.query.hours ?? '24';
        if (section==='usage' && !['1','6','12','24','48','168'].includes(hours))
          return error(res,422,'Choose a supported usage time range.');
        const data=await provider[section](row.instance_id,hours);
        if (section!=='usage') return res.json(data);
        const {metrics,state}=data;
        if (state==='retired') return res.json({metrics:null,state,hours:Number(hours)});
        const usage=customerMetrics(metrics,{adminUsage:true,hours:Number(hours)});
        if (!usage) return error(res,502,'Usage monitoring is temporarily unavailable.');
        res.json({metrics:usage,state:state==='stopped'?'stopped':'active',hours:Number(hours)});
      }
      catch (failure) {
        if (section==='logs' && failure.status===409) return error(res,409,'Odoo logs are temporarily unavailable. Try refreshing.');
        const labels={backups:'Backup history',logs:'Odoo logs',usage:'Usage monitoring'};
        error(res,502,labels[section]+' is temporarily unavailable.');
      }
    });
  }
  const restorePath='/api/admin/subscriptions/:id/restores';
  app.get(restorePath,account,admin,async(req,res)=>{
    if (!uuid.test(req.params.id) || !provider?.restore) return error(res,404,'Backup restore is unavailable.');
    const {rows}=await db.query(
      `SELECT id,status,instance_id,instance_url,odoo_subdomain,restore_backup_id,restore_monthly_usd_cents
       FROM subscriptions WHERE restore_source_id=$1 ORDER BY requested_at DESC,id`,[req.params.id]);
    const restores=await Promise.all(rows.map(async({instance_id,...row})=>{
      const progress=instance_id && row.status==='provisioning' ?
        await provider.restore(instance_id).catch(()=>null) : null;
      return {...row,phase:progress?.phase || row.status,report:progress?.report || null};
    }));
    res.json({restores,domain:env.STORE_ODOO_DOMAIN || 'dev.odootec.com'});
  });

  app.post(restorePath,account,admin,async(req,res)=>{
    const {backupId,subdomain}=req.body || {};
    if (!uuid.test(req.params.id) || !provider?.restore) return error(res,404,'Backup restore is unavailable.');
    if (typeof backupId!=='string' || !/^[a-z0-9-]{1,63}$/.test(backupId) || !validSubdomain(subdomain))
      return error(res,422,'Choose a backup and enter a valid Odoo address.');
    const {rows:[source]}=await db.query(
      `SELECT s.*,a.email,coalesce(s.company_name,a.company) AS company FROM subscriptions s
       JOIN accounts a ON a.id=s.account_id WHERE s.id=$1`,[req.params.id]);
    if (!source || source.instance_id!=='managed-'+source.id || !['ready','retired'].includes(source.status))
      return error(res,404,'This subscription has no managed backup source.');
    if (!canApprove(source)) return error(res,403,'This customer cannot be provisioned yet.');
    async function existing() {
      const {rows:[row]}=await db.query(
        `SELECT id FROM subscriptions WHERE restore_source_id=$1 AND restore_backup_id=$2
         AND odoo_subdomain=$3 AND status IN ('provisioning','ready','failed')`,[source.id,backupId,subdomain]);
      return row;
    }
    const previous=await existing();
    if (previous) return res.json({id:previous.id});
    try {
      const {backups}=await provider.backups(source.instance_id);
      if (!backups.some(backup=>backup.id===backupId && backup.restorable===true))
        return error(res,409,'This backup is unavailable for restore.');
      if (!await addressAvailable(subdomain)) return error(res,409,'This Odoo address is already in use.');
    } catch { return error(res,503,'Could not verify the backup or Odoo address. Try again shortly.'); }
    const restored=await transaction(db,async client=>{
      const {rows:[row]}=await client.query(
        `INSERT INTO subscriptions (account_id,solution,term,seats,status,reviewed_by,reviewed_at,
           odoo_subdomain,company_name,restore_source_id,restore_backup_id)
         SELECT account_id,solution,term,seats,'provisioning',$2,now(),$3,$4,id,$5 FROM subscriptions
         WHERE id=$1 AND status IN ('ready','retired') AND instance_id=$6 RETURNING id`,
        [source.id,req.account.id,subdomain,source.company.slice(0,89)+' (restored)',backupId,source.instance_id]);
      if (row) await enqueue(client,'provision','provision:'+row.id,{
        subscriptionId:row.id,managed:true,restore:true,company:source.company.slice(0,100)
      });
      return row;
    }).catch(async failure=>{
      if (failure.code==='23505' && failure.constraint==='store_approved_odoo_subdomain') return await existing();
      throw failure;
    });
    if (!restored) return error(res,409,'The address or subscription changed. Refresh and try again.');
    res.status(201).json({id:restored.id});
  });

  app.post(restorePath+'/:target/activate',account,admin,async(req,res)=>{
    if (!uuid.test(req.params.id) || !uuid.test(req.params.target) || !provider?.restore)
      return error(res,404,'Restore unavailable.');
    const {monthlyUsdCents,confirmation}=req.body || {};
    if (!Number.isInteger(monthlyUsdCents) || monthlyUsdCents<=0 || monthlyUsdCents>100000000)
      return error(res,422,'Enter the agreed monthly USD charge.');
    const {rows:[target]}=await db.query(
      `SELECT s.id,s.status,s.instance_id,s.odoo_subdomain,a.email FROM subscriptions s
       JOIN accounts a ON a.id=s.account_id WHERE s.id=$1 AND s.restore_source_id=$2`,
      [req.params.target,req.params.id]);
    if (!target || target.instance_id!=='managed-'+target.id || !['provisioning','ready'].includes(target.status))
      return error(res,404,'Restore unavailable.');
    if (!canApprove(target)) return error(res,403,'This customer cannot be provisioned yet.');
    if (confirmation!==target.odoo_subdomain+'.'+(env.STORE_ODOO_DOMAIN || 'dev.odootec.com'))
      return error(res,422,'Type the exact new Odoo hostname to activate this instance.');
    try {
      const progress=await provider.restore(target.instance_id);
      if (!['review','activating','activated'].includes(progress.phase))
        return error(res,409,'Wait for the restored database to pass its checks.');
      const {rowCount}=await db.query(
        `UPDATE subscriptions SET restore_monthly_usd_cents=$2 WHERE id=$1
         AND (restore_monthly_usd_cents IS NULL OR restore_monthly_usd_cents=$2)`,[target.id,monthlyUsdCents]);
      if (!rowCount) return error(res,409,'This restore already has an agreed monthly charge.');
      const activated=await provider.restore(target.instance_id,{action:'activate'});
      res.json({phase:activated.phase});
    } catch (failure) {
      if (failure.status===409) return error(res,409,'Restore activation is temporarily blocked. Refresh and try again.');
      error(res,502,'Could not confirm restore activation. Refresh and try again.');
    }
  });

  app.get('/api/admin/updates',account,admin,async(req,res)=>{
    const page=Number(req.query.page || 1);
    const solution=req.query.solution ?? 'construction';
    if (!Number.isSafeInteger(page) || page<1 || page>10000) return error(res,422,'Choose a valid page.');
    if (!solutions.has(solution)) return error(res,422,'Choose a valid SaaS package.');
    const {rows}=await db.query(`SELECT s.id,s.instance_id,s.instance_url,coalesce(s.company_name,a.company) AS company
      FROM subscriptions s JOIN accounts a ON a.id=s.account_id
      WHERE s.solution=$1 AND s.status='ready' AND s.instance_id='managed-'||s.id::text
      ORDER BY lower(coalesce(s.company_name,a.company)),s.id LIMIT 11 OFFSET $2`,[solution,(page-1)*10]);
    let upgradesSupported=false, linkUnavailable=false;
    try { upgradesSupported=(await provider.rollout(null,solution)).linked===true; }
    catch { linkUnavailable=true; }
    const subscriptions=await Promise.all(rows.slice(0,10).map(async({instance_id,...row})=>{
      if (!upgradesSupported) return row;
      try { return {...row,...await provider.updates(instance_id,null,solution)}; }
      catch { return {...row,reason:'Release status temporarily unavailable.'}; }
    }));
    res.json({solution,upgradesSupported,linkUnavailable,subscriptions,hasMore:rows.length>10});
  });
  app.all('/api/admin/updates/rollout',account,admin,async(req,res)=>{
    if (!['GET','POST'].includes(req.method)) return error(res,405,'Method not allowed.');
    const solution=req.query.solution ?? 'construction';
    if (!solutions.has(solution)) return error(res,422,'Choose a valid SaaS package.');
    const input=req.method==='POST'?req.body:null;
    if (!provider?.managed || !provider.rollout) return error(res,503,'SaaS Kit rollouts are unavailable.');
    if (req.method==='POST' && (!input || !['start','cancel'].includes(input.action)))
      return error(res,422,'Choose a rollout action.');
    if (input?.action==='start') {
      if (!Array.isArray(input.targets) || !input.targets.length || input.targets.length>50 ||
          input.targets.some(t=>typeof t?.id!=='string' || !uuid.test(t.id)) ||
          new Set(input.targets.map(t=>t.id)).size!==input.targets.length)
        return error(res,422,'Select between 1 and 50 different customers.');
      const {rows}=await db.query(`SELECT id,instance_url FROM subscriptions
        WHERE id=ANY($1::uuid[]) AND status='ready' AND solution=$2 AND instance_id='managed-'||id::text`,
      [input.targets.map(t=>t.id),solution]);
      const urls=new Map(rows.map(row=>[row.id,safeInstanceUrl(row.instance_url)]));
      if (input.targets.some(t=>!urls.get(t.id) || new URL(urls.get(t.id)).hostname!==t.host))
        return error(res,409,'A selected customer changed. Refresh and review the selection.');
    }
    try {
      const result=await provider.rollout(input,solution);
      // A finished rollout is history: say which of its customers have been retired since.
      const targets=result?.rollout?.targets;
      if (Array.isArray(targets) && targets.length) {
        const ids=targets.map(t=>t?.id).filter(id=>typeof id==='string' && uuid.test(id));
        const {rows}=ids.length ? await db.query("SELECT id,CASE WHEN deleted_at IS NOT NULL THEN 'deleted' ELSE status END AS status FROM subscriptions WHERE id=ANY($1::uuid[])",[ids]) : {rows:[]};
        result.rollout.targets=markRetiredTargets(targets,new Map(rows.map(row=>[row.id,row.status])));
      }
      res.status(input?.action==='start'?202:200).json(result);
    }
    catch (failure) {
      if ([409,422].includes(failure.status)) return error(res,failure.status,failure.detail || 'Review the rollout and try again.');
      error(res,502,'HMLAB could not load or save the rollout.');
    }
  });
  app.post('/api/admin/subscriptions/:id/updates',account,admin,async(req,res)=>{
    const {id}=req.params;
    const {release,serving,confirmation}=req.body || {};
    if (!uuid.test(id) || !/^[a-f0-9]{40}$/.test(release) || !/^[a-f0-9]{40}$/.test(serving) ||
        typeof confirmation!=='string') return error(res,422,'Review the release and confirm the Odoo hostname.');
    const {rows:[row]}=await db.query("SELECT solution,instance_id,instance_url FROM subscriptions WHERE id=$1 AND status='ready'",[id]);
    if (row?.instance_id!=='managed-'+id || !solutions.has(row.solution) || !safeInstanceUrl(row.instance_url) || !provider?.updates)
      return error(res,404,'Managed SaaS subscription unavailable.');
    if (new URL(row.instance_url).hostname!==confirmation) return error(res,422,'Type the exact Odoo hostname.');
    try {
      await provider.updates(row.instance_id,{release,serving,confirmation},row.solution);
      res.status(202).json({accepted:true});
    } catch (failure) {
      if (failure.status===409) return error(res,409,failure.detail || 'The subscription or release changed. Refresh and retry.');
      error(res,502,'HMLAB could not queue the subscription update.');
    }
  });
  // Subscriptions that failed during provisioning never served a customer: they are discarded
  // (HMLAB removes any partial resources) instead of retired through a final backup.
  async function failedRetirement(req,res,row,input) {
    const id=req.params.id;
    if (!row.instance_id) {
      // HMLAB never reserved an instance: nothing to clean up outside the Store.
      if (!input) return res.json({retirement:null,discard:true,hostname:id});
      if (input.action!=='discard') return error(res,409,'This subscription never became ready. Retire it instead.');
      if (input.confirmation!==id) return error(res,422,'Type the exact subscription ID to confirm.');
      await db.query("UPDATE subscriptions SET status='retired' WHERE id=$1 AND status='failed' AND instance_id IS NULL",[id]);
      return res.status(202).json({retirement:{phase:'retired',discarded:true},discard:true,hostname:id});
    }
    if (row.instance_id!=='managed-'+id || !provider?.retirement) {
      if (input) return error(res,409,'Retirement requires a provisioned HMLAB subscription.');
      return res.json({retirement:null,hostname:null});
    }
    try {
      if (input && input.action!=='discard') return error(res,409,'This subscription never became ready. Retire it instead.');
      if (input) await db.query(`INSERT INTO jobs(kind,dedupe_key,payload,available_at) VALUES('retirement',$1,$2,now()+interval '15 seconds')
          ON CONFLICT(dedupe_key) DO UPDATE SET available_at=excluded.available_at,completed_at=NULL,attempts=0
          WHERE jobs.completed_at IS NOT NULL`,['retirement:'+id,{subscriptionId:id}]);
      const result=await provider.retirement(row.instance_id,input);
      res.status(input ? 202 : 200).json({retirement:result.retirement ?? null,discard:true,hostname:result.hostname ?? null});
    } catch (failure) {
      if (failure.status===409) return error(res,409,failure.detail || 'The subscription is busy. Try again shortly.');
      error(res,502,'HMLAB could not complete the retirement request.');
    }
  }
  // Deleting a retired subscription: HMLAB keeps the final and two newest other backups for 12 months,
  // removes the rest and archives the repository; the Store then hides the subscription from the customer.
  async function markDeleted(id,adminId) {
    await db.query("UPDATE subscriptions SET deleted_at=now(),deleted_by=$2 WHERE id=$1 AND status='retired' AND deleted_at IS NULL",[id,adminId]);
  }
  async function legacyRetiredDeletion(req,res,row,input) {
    // Retired orders of the earlier provider have no HMLAB backups; deletion only hides them.
    if (!input) return res.json({retirement:{phase:'retired',legacy:true},legacy:true,hostname:req.params.id,deleted_at:row.deleted_at});
    if (input.action!=='purge') return error(res,409,'This retired subscription can only be deleted.');
    if (input.confirmation!==req.params.id) return error(res,422,'Type the exact subscription ID to confirm.');
    await markDeleted(req.params.id,req.account.id);
    res.status(202).json({retirement:{phase:'retired',legacy:true},legacy:true,hostname:req.params.id,deleted:true});
  }
  async function adminRetirement(req,res,input) {
    if (!uuid.test(req.params.id)) return error(res,404,'Subscription unavailable.');
    const {rows:[row]} = await db.query('SELECT status,instance_id,instance_url,deleted_at FROM subscriptions WHERE id=$1',[req.params.id]);
    if (row?.status==='retired' && row.instance_id!=='managed-'+req.params.id) return legacyRetiredDeletion(req,res,row,input);
    if (input?.action==='purge' && row?.status!=='retired') return error(res,409,'Only retired subscriptions can be deleted.');
    if (row?.status==='failed') return failedRetirement(req,res,row,input);
    if (input?.action==='discard') return error(res,409,'Only subscriptions that failed during provisioning can be discarded.');
    if (!row || row.instance_id!=='managed-'+req.params.id || !['ready','retired'].includes(row.status) || !provider?.retirement) {
      if (input) return error(res,409,'Retirement requires a provisioned HMLAB subscription.');
      return res.json({retirement:null,hostname:null});
    }
    try {
      const hostname = safeInstanceUrl(row.instance_url) ? new URL(row.instance_url).hostname : null;
      if (input && (!hostname || input.confirmation!==hostname)) return error(res,422,'Type the exact Odoo hostname to confirm.');
      // Persist a polling job before submitting destructive intent to HMLAB.
      if (input?.action==='delete') {
        await db.query(`INSERT INTO jobs(kind,dedupe_key,payload,available_at) VALUES('retirement',$1,$2,now()+interval '15 seconds')
          ON CONFLICT(dedupe_key) DO UPDATE SET available_at=excluded.available_at,completed_at=NULL,attempts=0
          WHERE jobs.completed_at IS NOT NULL`,['retirement:'+req.params.id,{subscriptionId:req.params.id}]);
      }
      if (input?.action==='purge') {
        await db.query(`INSERT INTO jobs(kind,dedupe_key,payload,available_at) VALUES('retirement',$1,$2,now()+interval '15 seconds')
          ON CONFLICT(dedupe_key) DO UPDATE SET available_at=excluded.available_at,completed_at=NULL,attempts=0,payload=excluded.payload
          WHERE jobs.completed_at IS NOT NULL`,['deletion:'+req.params.id,{subscriptionId:req.params.id,purge:true,adminId:req.account.id}]);
      }
      const result=await provider.retirement(row.instance_id,input);
      if (result?.retirement?.purge?.phase==='done' && !row.deleted_at) await markDeleted(req.params.id,req.account.id);
      res.status(input ? 202 : 200).json({...result,hostname,deleted_at:row.deleted_at});
    } catch (failure) {
      if (failure.status===409) return error(res,409,failure.detail || 'The subscription is busy. Try again shortly.');
      error(res,502,'HMLAB could not complete the retirement request.');
    }
  }
  app.get('/api/admin/subscriptions/:id/retirement',account,admin,(req,res)=>adminRetirement(req,res));
  app.post('/api/admin/subscriptions/:id/retirement',account,admin,async(req,res)=>{
    const {action,confirmation}=req.body || {};
    if (!['prepare','delete','discard','purge'].includes(action) || typeof confirmation!=='string')
      return error(res,422,'Choose an action and type the exact Odoo hostname.');
    await adminRetirement(req,res,{action,confirmation});
  });
  app.delete('/api/admin/requests/:id', account, admin, async (req, res) => {
    const { id } = req.params;
    if (!uuid.test(id)) return error(res,404,'Subscription unavailable.');
    const result = await transaction(db, async client => {
      const { rows:[request] } = await client.query(
        'SELECT status, instance_id FROM subscriptions WHERE id=$1 FOR UPDATE', [id]);
      if (!request) return 404;
      // A failed order that HMLAB never accepted (no instance) can be deleted too.
      if (!['review','declined','failed'].includes(request.status) || request.instance_id) return 409;
      const { rows:[receipt] } = await client.query(
        'SELECT completed_at IS NULL AND lease_until > now() AS sending FROM jobs WHERE dedupe_key=$1 FOR UPDATE',
        ['received:'+id]);
      if (receipt?.sending) return 423;
      await client.query('DELETE FROM jobs WHERE dedupe_key = ANY($1)', [['received:'+id,'provision:'+id]]);
      await client.query('DELETE FROM subscriptions WHERE id=$1', [id]);
      return 204;
    });
    if (result === 404) return error(res,404,'Subscription unavailable.');
    if (result === 409) return error(res,409,'Only pending, declined or failed requests without an instance can be deleted.');
    if (result === 423) return error(res,423,'The receipt email is being sent. Try again shortly.');
    res.sendStatus(204);
  });
  app.post('/api/admin/requests/:id/decision', openForRequests, account, admin, async (req, res) => {
    const { decision } = req.body || {};
    if (!uuid.test(req.params.id) || !['approve','decline'].includes(decision)) return error(res,422,'Choose an approval decision.');
    const approved = decision === 'approve';
    const { rows:[current] } = await db.query('SELECT s.solution,s.status,s.odoo_subdomain,a.email FROM subscriptions s JOIN accounts a ON a.id=s.account_id WHERE s.id=$1',[req.params.id]);
    if (!current || current.status !== 'review') return error(res,409,'This request has already been reviewed.');
    let template = null;
    if (approved) {
      if (!canApprove(current)) return error(res,403,'This customer cannot be provisioned yet.');
      try {
        if (current.odoo_subdomain && !await addressAvailable(current.odoo_subdomain))
          return error(res,409,'This Odoo address is no longer available.');
        template = await provider?.resolveTemplate(current.solution);
      }
      catch { return error(res,503,'The source project could not be checked. Try again shortly.'); }
      if (!template) return error(res,503,'This package has no approved HMLAB release.');
    }
    const result = await transaction(db, async client => {
      const { rows:[row] } = await client.query(
        "UPDATE subscriptions SET status=$2,template=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1 AND status='review' RETURNING "+projection,
        [req.params.id,approved?'provisioning':'declined',template,req.account.id]);
      if (row && approved) await enqueue(client,'provision','provision:'+row.id,{ subscriptionId:row.id, ...(managed && {managed:true}) });
      return row;
    }).catch(failure => {
      if (failure.code === '23505' && failure.constraint === 'store_approved_odoo_subdomain') return 'address-taken';
      throw failure;
    });
    if (result === 'address-taken') return error(res,409,'This Odoo address is already reserved by another approved subscription.');
    if (!result) return error(res,409,'This request has already been reviewed.');
    res.json({ subscription:result });
  });

  app.use('/api', (_req, res) => error(res,404,'Endpoint unavailable.'));
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  app.use(express.static(dist, { index:false, maxAge:3600000 }));
  app.get(/.*/, (_req, res) => res.sendFile(dist+'/index.html'));
  app.use((failure, _req, res, _next) => {
    if (failure.status === 400 || failure.status === 413) return error(res,failure.status,'Invalid request body.');
    console.error('Store request failed', failure.code || failure.name);
    error(res,500,'Something went wrong. Try again.');
  });
  return app;
}
