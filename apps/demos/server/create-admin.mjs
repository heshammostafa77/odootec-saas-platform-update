// Create the first Demos administrator (hmr@odootec.com), or reset an administrator's password.
// The password is read from stdin and never echoed. Google Authenticator is enrolled at first sign-in.
// Run inside the web pod: node server/create-admin.mjs hmr@odootec.com [--reset-password] < password-file
import { readFileSync } from 'node:fs';
import { connect, transaction } from './db.mjs';
import { hashPassword, normalizeEmail, validEmail, validPassword } from './security.mjs';
const email = normalizeEmail(process.argv[2]);
const reset = process.argv[3] === '--reset-password';
const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!validEmail(email) || !validPassword(password)) throw new Error('Provide an email and a password of 12–128 characters over stdin.');
const db = connect();
try {
  const hash = await hashPassword(password);
  if (reset) {
    await transaction(db, async client => {
      const { rows: [admin] } = await client.query(
        "UPDATE accounts SET password_hash=$2,failed_logins=0,login_locked_until=NULL WHERE email=$1 AND role='admin' RETURNING id", [email, hash]);
      if (!admin) throw new Error('Demos administrator does not exist.');
      await client.query('DELETE FROM sessions WHERE account_id=$1', [admin.id]);
      await client.query('DELETE FROM password_resets WHERE account_id=$1', [admin.id]);
    });
    console.log('Demos administrator password updated.');
  } else {
    await transaction(db, async client => {
      await client.query(
        "INSERT INTO accounts(email,full_name,password_hash,role,status,reviewed_at) VALUES ($1,'Administrator',$2,'admin','active',now())", [email, hash]);
      await client.query("INSERT INTO demo_events(actor_email,action,subject) VALUES ('cli','admin.created',$1)", [email]);
    });
    console.log('Demos administrator created.');
  }
} finally { await db.end(); }
