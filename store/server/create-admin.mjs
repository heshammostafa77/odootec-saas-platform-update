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
        "UPDATE accounts SET password_hash=$2 WHERE email=$1 AND role='admin' RETURNING id", [email, hash]);
      if (!admin) throw new Error('Store administrator does not exist.');
      await client.query('DELETE FROM sessions WHERE account_id=$1', [admin.id]);
      await client.query('DELETE FROM password_resets WHERE account_id=$1', [admin.id]);
    });
    console.log('Store administrator password updated.');
  } else {
    await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ($1,'OdooTec',$2,'admin')", [email, hash]);
    console.log('Store administrator created.');
  }
} finally { await db.end(); }
