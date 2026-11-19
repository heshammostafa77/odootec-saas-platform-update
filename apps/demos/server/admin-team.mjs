import { enqueue, transaction } from './db.mjs';
import { event } from './jobs.mjs';
import { digest, hashPassword, newToken, normalizeEmail, validEmail, validPassword } from './security.mjs';

const error = (res, status, message) => res.status(status).json({ error: message });
// Route bodies run in a transaction and return [status, body]; the reply is sent after COMMIT.
const fail = (status, message) => [status, { error: message }];
const reply = (res, [status, body]) => status === 204 ? res.sendStatus(204) : res.status(status).json(body);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validToken = value => typeof value === 'string' && /^[\w-]{43}$/.test(value);
export const INVITATION_HOURS = 72;
export const MAX_PENDING_INVITATIONS = 10;
const pending = 'accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()';

// Administrators invite further administrators by email (copied and trimmed from the Store).
// Inviting or removing one needs a current sign-in code; every change is in the activity log.
export function registerAdminTeam(app, { db, account, admin, limitAuth, confirmCode, signIn }) {
  async function invite(client, req, email, fullName) {
    const token = newToken();
    await client.query(`UPDATE admin_invitations SET revoked_at=now() WHERE email=$1 AND ${pending}`, [email]);
    const { rows: [row] } = await client.query(
      `INSERT INTO admin_invitations(token_hash,email,full_name,invited_by,expires_at)
       VALUES ($1,$2,$3,$4,now()+make_interval(hours=>$5)) RETURNING id`,
      [digest(token), email, fullName, req.account.id, INVITATION_HOURS]);
    await enqueue(client, 'invite', 'invite:' + digest(token), { email, token, invitedBy: req.account.email });
    return row.id;
  }

  app.get('/api/admin/administrators', account, admin, async (req, res) => {
    const { rows: administrators } = await db.query(
      `SELECT a.id,a.email,a.full_name,a.created_at,a.last_sign_in_at,
         EXISTS (SELECT 1 FROM account_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enrolled
       FROM accounts a WHERE a.role='admin' AND a.status='active' ORDER BY lower(coalesce(a.full_name,a.email))`);
    const { rows: invitations } = await db.query(
      `SELECT i.id,i.email,i.full_name,i.created_at,i.expires_at,i.expires_at<=now() AS expired,b.email AS invited_by
       FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
       WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 50`);
    res.json({ administrators: administrators.map(row => ({ ...row, self: row.id === req.account.id })), invitations });
  });

  app.post('/api/admin/invitations', account, admin, limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (!validEmail(email)) return error(res, 422, 'Enter a valid email address.');
    if (fullName.length > 100 || /[\u0000-\u001f\u007f]/.test(fullName)) return error(res, 422, 'Enter a name of up to 100 characters.');
    reply(res, await transaction(db, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.admin_invitations'))");
      const refused = await confirmCode(client, req);
      if (refused) return fail(...refused);
      const { rows: [existing] } = await client.query('SELECT role FROM accounts WHERE email=$1', [email]);
      if (existing?.role === 'admin') return fail(409, 'This email is already an administrator.');
      if (existing) return fail(409, 'This email belongs to a consultant account. Invite a different email.');
      const { rows: [count] } = await client.query(`SELECT count(*)::int AS n FROM admin_invitations WHERE ${pending} AND email<>$1`, [email]);
      if (count.n >= MAX_PENDING_INVITATIONS) return fail(409, 'There are already ' + MAX_PENDING_INVITATIONS + ' pending invitations. Revoke one first.');
      const id = await invite(client, req, email, fullName || null);
      await event(client, 'admin.invited', { actor: req.account, subject: email });
      return [201, { invitation: { id, email } }];
    }));
  });

  app.delete('/api/admin/invitations/:id', account, admin, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Invitation unavailable.');
    reply(res, await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        'UPDATE admin_invitations SET revoked_at=now() WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING email', [req.params.id]);
      if (!row) return fail(404, 'Invitation unavailable.');
      await event(client, 'admin.invitation-revoked', { actor: req.account, subject: row.email });
      return [204];
    }));
  });

  // Public: the invitation link (token in the URL fragment) shows its email, then creates the account.
  app.post('/api/invitations/lookup', limitAuth, async (req, res) => {
    if (!validToken(req.body?.token)) return error(res, 422, 'Open the invitation link from your email.');
    const { rows: [row] } = await db.query(
      `SELECT i.email,i.full_name,b.email AS invited_by FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
       WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()`, [digest(req.body.token)]);
    if (!row) return error(res, 410, 'This invitation is expired, revoked or already used. Ask an administrator for a new one.');
    res.json({ invitation: { email: row.email, fullName: row.full_name, invitedBy: row.invited_by } });
  });
  app.post('/api/invitations/accept', limitAuth, async (req, res) => {
    const { token, password } = req.body || {};
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (!validToken(token)) return error(res, 422, 'Open the invitation link from your email.');
    if (!fullName || fullName.length > 100 || /[\u0000-\u001f\u007f]/.test(fullName)) return error(res, 422, 'Enter your full name (up to 100 characters).');
    if (!validPassword(password)) return error(res, 422, 'Choose a password of 12–128 characters.');
    const passwordHash = await hashPassword(password);
    const created = await transaction(db, async client => {
      const { rows: [invitation] } = await client.query(
        `SELECT i.id,i.email FROM admin_invitations i
         WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() FOR UPDATE`, [digest(token)]);
      if (!invitation) return 'expired';
      const { rows: [row] } = await client.query(
        "INSERT INTO accounts(email,full_name,password_hash,role,status,reviewed_at) VALUES ($1,$2,$3,'admin','active',now()) ON CONFLICT(email) DO NOTHING RETURNING id,email,role",
        [invitation.email, fullName, passwordHash]);
      if (!row) return 'exists';
      await client.query('UPDATE admin_invitations SET accepted_at=now(),accepted_account=$2 WHERE id=$1', [invitation.id, row.id]);
      await event(client, 'admin.joined', { actor: { id: row.id, email: row.email }, subject: row.email });
      return row;
    });
    if (created === 'expired') return error(res, 410, 'This invitation is expired, revoked or already used. Ask an administrator for a new one.');
    if (created === 'exists') return error(res, 409, 'This email already has an account. Ask an administrator for help.');
    // The new session must set up an authenticator before any admin page opens.
    await signIn(req, res, created.id);
    res.status(201).json({ account: created, mfa: 'required' });
  });
}
