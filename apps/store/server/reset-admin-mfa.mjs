// Remove a Store administrator's authenticator and recovery codes after a lost device.
// The administrator signs in again with their password and sets up a new authenticator.
// Run inside the Store web pod: node server/reset-admin-mfa.mjs admin@example.com
import { connect, transaction } from './db.mjs';
import { normalizeEmail, validEmail } from './security.mjs';
const email = normalizeEmail(process.argv[2]);
if (!validEmail(email)) throw new Error('Provide the administrator email address.');
const db = connect();
try {
  await transaction(db, async client => {
    const { rows: [admin] } = await client.query("SELECT id FROM accounts WHERE email=$1 AND role='admin'", [email]);
    if (!admin) throw new Error('Store administrator does not exist.');
    await client.query('DELETE FROM admin_mfa WHERE account_id=$1', [admin.id]);
    await client.query('DELETE FROM admin_recovery_codes WHERE account_id=$1', [admin.id]);
    await client.query('DELETE FROM sessions WHERE account_id=$1', [admin.id]);
  });
  console.log('Store administrator authenticator removed. They must set up a new one at the next sign-in.');
} finally { await db.end(); }
