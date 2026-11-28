import { enqueue, transaction } from './db.mjs';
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

// Store administrators invite other administrators by email. All administrators have the same
// rights. Inviting or removing one needs a current sign-in code (step-up); the other
// administrators get an email when someone joins or is removed; every change is in admin_events.
export function registerAdminTeam(app, { db, account, admin, limitAuth, confirmCode, signIn }) {
  const event = (client, actor, action, subject) => client.query(
    'INSERT INTO admin_events(actor_email,action,subject_email) VALUES ($1,$2,$3) RETURNING id', [actor, action, subject]);
  // One alert email per administrator (except the one who acted), plus extra recipients.
  async function alert(client, eventId, action, { actorId, actorEmail, subjectEmail, extra = [] }) {
    const { rows } = await client.query("SELECT id,email FROM accounts WHERE role='admin' AND id<>$1", [actorId]);
    for (const recipient of [...rows, ...extra])
      await enqueue(client, 'admin-alert', 'admin-alert:' + eventId + ':' + recipient.email,
        { email: recipient.email, action, actorEmail, subjectEmail });
  }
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
         EXISTS (SELECT 1 FROM admin_mfa m WHERE m.account_id=a.id AND m.enabled_at IS NOT NULL) AS mfa_enrolled
       FROM accounts a WHERE a.role='admin' ORDER BY lower(coalesce(a.full_name,a.email))`);
    // Open invitations, including expired ones so they can be resent or revoked.
    const { rows: invitations } = await db.query(
      `SELECT i.id,i.email,i.full_name,i.created_at,i.expires_at,i.expires_at<=now() AS expired,b.email AS invited_by
       FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
       WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 50`);
    const { rows: events } = await db.query('SELECT at,actor_email,action,subject_email FROM admin_events ORDER BY at DESC LIMIT 20');
    res.json({ administrators: administrators.map(row => ({ ...row, self: row.id === req.account.id })), invitations, events });
  });

  app.post('/api/admin/invitations', account, admin, limitAuth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    if (!validEmail(email)) return error(res, 422, 'Enter a valid email address.');
    if (fullName.length > 100 || /[\u0000-\u001f\u007f]/.test(fullName)) return error(res, 422, 'Enter a name of up to 100 characters.');
    reply(res, await transaction(db, async client => {
      // Serialize invitations so the pending limit holds.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_store.admin_invitations'))");
      const refused = await confirmCode(client, req);
      if (refused) return fail(...refused);
      const { rows: [existing] } = await client.query('SELECT role FROM accounts WHERE email=$1', [email]);
      if (existing?.role === 'admin') return fail(409, 'This email is already an administrator.');
      if (existing) return fail(409, 'This email belongs to a customer account. Customer and administrator accounts stay separate; invite a different email.');
      const { rows: [count] } = await client.query(`SELECT count(*)::int AS n FROM admin_invitations WHERE ${pending} AND email<>$1`, [email]);
      if (count.n >= MAX_PENDING_INVITATIONS) return fail(409, 'There are already ' + MAX_PENDING_INVITATIONS + ' pending invitations. Revoke one first.');
      const id = await invite(client, req, email, fullName || null);
      await event(client, req.account.email, 'invited', email);
      return [201, { invitation: { id, email } }];
    }));
  });

  // A new link (the old one stops working) and a new 72-hour window.
  app.post('/api/admin/invitations/:id/resend', account, admin, limitAuth, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Invitation unavailable.');
    reply(res, await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        `SELECT email,full_name FROM admin_invitations WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL FOR UPDATE`, [req.params.id]);
      if (!row) return fail(404, 'Invitation unavailable.');
      if ((await client.query('SELECT 1 FROM accounts WHERE email=$1', [row.email])).rowCount)
        return fail(409, 'This email already has an account.');
      const id = await invite(client, req, row.email, row.full_name);
      await event(client, req.account.email, 'resent', row.email);
      return [200, { invitation: { id, email: row.email } }];
    }));
  });

  app.delete('/api/admin/invitations/:id', account, admin, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Invitation unavailable.');
    reply(res, await transaction(db, async client => {
      const { rows: [row] } = await client.query(
        `UPDATE admin_invitations SET revoked_at=now() WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING email`, [req.params.id]);
      if (!row) return fail(404, 'Invitation unavailable.');
      await event(client, req.account.email, 'revoked', row.email);
      return [204];
    }));
  });

  // Remove administrator access: the account becomes a customer account and is signed out everywhere.
  app.post('/api/admin/administrators/:id/remove', account, admin, limitAuth, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Administrator unavailable.');
    if (req.params.id === req.account.id) return error(res, 409, 'You cannot remove your own administrator access.');
    reply(res, await transaction(db, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_store.admin_team'))");
      const refused = await confirmCode(client, req);
      if (refused) return fail(...refused);
      const { rows: admins } = await client.query("SELECT id,email FROM accounts WHERE role='admin' FOR UPDATE");
      const target = admins.find(row => row.id === req.params.id);
      if (!target) return fail(404, 'Administrator unavailable.');
      if (admins.length < 2) return fail(409, 'The Store must keep at least one administrator.');
      await client.query("UPDATE accounts SET role='customer' WHERE id=$1", [target.id]);
      await client.query('DELETE FROM sessions WHERE account_id=$1', [target.id]);
      // Their pending invitations go too, so a removed administrator keeps no way back in (security audit run 5).
      await client.query(`UPDATE admin_invitations SET revoked_at=now() WHERE invited_by=$1 AND ${pending}`, [target.id]);
      const { rows: [row] } = await event(client, req.account.email, 'removed', target.email);
      await alert(client, row.id, 'removed', { actorId: req.account.id, actorEmail: req.account.email, subjectEmail: target.email,
        extra: [{ email: target.email }] });
      return [200, { removed: target.email }];
    }));
  });

  // Public: the invitation link (token in the URL fragment) shows its email, then creates the account. It works only
  // while the person who sent it is still an administrator.
  app.post('/api/invitations/lookup', limitAuth, async (req, res) => {
    if (!validToken(req.body?.token)) return error(res, 422, 'Open the invitation link from your email.');
    const { rows: [row] } = await db.query(
      `SELECT i.email,i.full_name,b.email AS invited_by FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
       WHERE i.token_hash=$1 AND b.role='admin' AND ${pending.replace(/(accepted_at|revoked_at|expires_at)/g, 'i.$1')}`, [digest(req.body.token)]);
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
      // Wait for any administrator removal in progress, so its revocation is seen (security audit run 8).
      await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_store.admin_team'))");
      const { rows: [invitation] } = await client.query(
        `SELECT i.id,i.email,b.email AS invited_by FROM admin_invitations i LEFT JOIN accounts b ON b.id=i.invited_by
         WHERE i.token_hash=$1 AND b.role='admin' AND ${pending.replace(/(accepted_at|revoked_at|expires_at)/g, 'i.$1')} FOR UPDATE OF i`, [digest(token)]);
      if (!invitation) return 'expired';
      const { rows: [row] } = await client.query(
        "INSERT INTO accounts(email,company,password_hash,role,full_name) VALUES ($1,'OdooTec',$2,'admin',$3) ON CONFLICT(email) DO NOTHING RETURNING id,email,company,role",
        [invitation.email, passwordHash, fullName]);
      if (!row) return 'exists';
      await client.query('UPDATE admin_invitations SET accepted_at=now(),accepted_account=$2 WHERE id=$1', [invitation.id, row.id]);
      await client.query(`UPDATE admin_invitations SET revoked_at=now() WHERE email=$1 AND ${pending}`, [invitation.email]);
      const { rows: [joined] } = await event(client, invitation.invited_by, 'joined', invitation.email);
      await alert(client, joined.id, 'joined', { actorId: row.id, actorEmail: invitation.invited_by, subjectEmail: invitation.email });
      return row;
    });
    if (created === 'expired') return error(res, 410, 'This invitation is expired, revoked or already used. Ask an administrator for a new one.');
    if (created === 'exists') return error(res, 409, 'This email already has an account. Ask an administrator for help.');
    // The new session must set up an authenticator before any admin page opens.
    await signIn(req, res, created.id);
    res.status(201).json({ account: created, mfa: 'required' });
  });
}
