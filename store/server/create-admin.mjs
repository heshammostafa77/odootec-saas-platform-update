import { readFileSync } from 'node:fs';
import { connect } from './db.mjs';
import { hashPassword, normalizeEmail, validEmail, validPassword } from './security.mjs';
const email = normalizeEmail(process.argv[2]);
const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!validEmail(email) || !validPassword(password)) throw new Error('Provide an email and a password of 12–128 characters over stdin.');
const db = connect();
try {
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ($1,'OdooTec',$2,'admin')", [email, await hashPassword(password)]);
  console.log('Store administrator created.');
} finally { await db.end(); }
