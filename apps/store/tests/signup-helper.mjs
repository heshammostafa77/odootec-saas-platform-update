import assert from 'node:assert/strict';

// Sign up and finish through the emailed link (L5): the token is read from the queued email.
export async function verifiedAccount(db, post, body) {
  const started = await post('/accounts', body);
  assert.equal(started.status, 202);
  const { rows:[job] } = await db.query(
    "SELECT payload->>'token' AS token FROM jobs WHERE kind='verify' AND payload->>'email'=$1 ORDER BY available_at DESC LIMIT 1",
    [String(body.email).trim().toLowerCase()]);
  assert.ok(job?.token, 'a verification email is queued');
  return post('/accounts/verify', { token:job.token, password:body.password });
}
