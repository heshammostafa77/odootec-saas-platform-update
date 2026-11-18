// Remove a Store account's authenticator and recovery codes after a lost device. Works for
// administrators and for customers who turned sign-in codes on. The person signs in again with their
// password; an administrator sets up a new authenticator, a customer can turn it on again later.
// Run inside the Store web pod: node server/reset-admin-mfa.mjs person@example.com
import { connect, transaction } from './db.mjs';
import { normalizeEmail, validEmail } from './security.mjs';
const email = normalizeEmail(process.argv[2]);
if (!validEmail(email)) throw new Error('Provide the account email address.');
const db = connect();
try {
  await transaction(db, async client => {
    const { rows: [account] } = await client.query('SELECT id FROM accounts WHERE email=$1', [email]);
    if (!account) throw new Error('Store account does not exist.');
    await client.query('DELETE FROM admin_mfa WHERE account_id=$1', [account.id]);
    await client.query('DELETE FROM admin_recovery_codes WHERE account_id=$1', [account.id]);
    await client.query('DELETE FROM sessions WHERE account_id=$1', [account.id]);
  });
  console.log('Store account authenticator removed. Sign in again with the password.');
} finally { await db.end(); }
