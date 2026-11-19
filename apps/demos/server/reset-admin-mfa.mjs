// Remove an account's authenticator and recovery codes after a lost device. The person signs in
// again with their password; an administrator must then set up a new authenticator at once.
// Run inside the web pod: node server/reset-admin-mfa.mjs person@odootec.com
import { connect, transaction } from './db.mjs';
import { normalizeEmail, validEmail } from './security.mjs';
const email = normalizeEmail(process.argv[2]);
if (!validEmail(email)) throw new Error('Provide the account email address.');
const db = connect();
try {
  await transaction(db, async client => {
    const { rows: [account] } = await client.query('SELECT id FROM accounts WHERE email=$1', [email]);
    if (!account) throw new Error('Demos account does not exist.');
    await client.query('DELETE FROM account_mfa WHERE account_id=$1', [account.id]);
    await client.query('DELETE FROM recovery_codes WHERE account_id=$1', [account.id]);
    await client.query('DELETE FROM sessions WHERE account_id=$1', [account.id]);
    await client.query("INSERT INTO demo_events(actor_email,action,subject) VALUES ('cli','account.mfa-reset',$1)", [email]);
  });
  console.log('Demos account authenticator removed. Sign in again with the password.');
} finally { await db.end(); }
