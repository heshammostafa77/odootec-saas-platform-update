import { randomUUID } from 'node:crypto';
import { enqueue, transaction } from './db.mjs';
import { engineHost } from './engine.mjs';
import { email } from './mail.mjs';

export const mailKinds = ['verify','exists','reset','invite','approval-request','approved','declined','demo-ready','expiry-warning'];
export const engineKinds = ['provision','stop','resume','remove'];
// Polling interval while the engine works, and how long a demo may stay queued or provisioning
// (the engine itself fails provisioning after 15 minutes; storage shortages keep it queued).
export const POLL_SECONDS = 15;
export const PROVISION_ATTEMPTS = 240;
const linkKinds = { verify:['pending_signups','verify:'], reset:['password_resets','reset:'] };

// A short, safe description of a failure for the log and jobs.error: codes only, never
// recipients, links, tokens or server replies (which can echo addresses).
export function failureSummary(failure) {
  const safe = value => value !== undefined && value !== null && /^[\w.-]{1,40}$/.test(String(value));
  const parts = [failure?.code, failure?.responseCode, failure?.status].filter(safe);
  return parts.length ? parts.join(' ') : safe(failure?.name) ? failure.name : 'unknown';
}

export const event = (client, action, { actor = null, demoId = null, subject = null, detail = {} } = {}) => client.query(
  'INSERT INTO demo_events(actor_id,actor_email,action,demo_id,subject,detail) VALUES ($1,$2,$3,$4,$5,$6)',
  [actor?.id ?? null, actor?.email ?? null, action, demoId, subject, detail]);

// Release a leased job: done (completed), or due again after delaySeconds.
async function settle(client, job, lease, { done, delaySeconds = POLL_SECONDS, error = null, payload }) {
  const { rowCount } = await client.query(`UPDATE jobs SET lease_token=NULL,lease_until=NULL,
      completed_at=CASE WHEN $3 THEN now() END,available_at=now()+($4 * interval '1 second'),error=$5,
      payload=coalesce($6,payload) WHERE id=$1 AND lease_token=$2`,
    [job.id, lease, done, delaySeconds, error, payload ?? null]);
  return rowCount === 1;
}

const engineMessage = failure => failure?.detail || (failure?.status === 409 ? 'The demo address or capacity is not available.' :
  failure?.status === 422 ? 'The template is not pinned or the request was refused.' : 'The demo engine refused the request.');

async function provision({ db, engine }, job, lease, demo) {
  if (!['requested','provisioning'].includes(demo.status)) return settle(db, job, lease, { done:true });
  let answer;
  try {
    if (demo.status === 'requested') {
      const common = { id:demo.id, company:demo.company, customerEmail:demo.owner_email, odooSubdomain:demo.label };
      answer = demo.kind === 'test'
        ? await engine.createTest({ ...common, package:demo.template_id, source:demo.test_source })
        : await engine.create({ ...common, template:demo.template_ref, term:1, seats:1 });
    } else answer = await engine.status(demo.id);
  } catch (failure) {
    // 409 (address taken, capacity full, same id with other input) and 422 (template not pinned)
    // from create are the engine's final word: the demo fails and frees its slot.
    if (demo.status === 'requested' && [409, 422].includes(failure.status)) {
      await transaction(db, async client => {
        if (!await settle(client, job, lease, { done:true, error:'Engine refused: ' + failure.status })) return;
        await client.query("UPDATE demos SET status='failed',last_error=$2 WHERE id=$1 AND status='requested'", [demo.id, engineMessage(failure)]);
        await event(client, 'demo.failed', { demoId:demo.id, subject:demo.label, detail:{ status:failure.status, error:engineMessage(failure) } });
      });
      return;
    }
    throw failure;
  }
  const host = engineHost(answer);
  if (answer?.id !== 'managed-' + demo.id || !['queued','provisioning','ready','failed'].includes(answer?.status) ||
      (answer.status === 'ready' && !host)) throw Object.assign(new Error('Invalid engine response.'), { code:'EBADRESPONSE' });
  await transaction(db, async client => {
    const { rows:[locked] } = await client.query('SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 FOR UPDATE', [job.id, lease]);
    if (!locked) return;
    const pending = ['queued','provisioning'].includes(answer.status);
    const status = pending && job.attempts < PROVISION_ATTEMPTS ? 'provisioning' : answer.status === 'ready' ? 'ready' : 'failed';
    // The engine may say why (for example the Odoo error from the first build): keep it for the consultant and admin.
    const reason = typeof answer.error === 'string' ? answer.error.replace(/\s+/g, ' ').trim().slice(0, 600) : '';
    const error = status === 'failed' ? (pending ? 'Provisioning did not finish in time.' :
      'The demo engine could not create this demo' + (reason ? ': ' + reason : '.')) : null;
    const { rows:[changed] } = await client.query(
      `UPDATE demos SET status=$2,host=coalesce($3,host),ready_at=CASE WHEN $2='ready' THEN now() ELSE ready_at END,last_error=$4
       WHERE id=$1 AND status IN ('requested','provisioning') RETURNING status`, [demo.id, status, host, error]);
    if (changed && status === 'ready') {
      await event(client, 'demo.ready', { demoId:demo.id, subject:host });
      if (demo.kind === 'demo') await enqueue(client, 'demo-ready', 'demo-ready:' + demo.id, { demoId:demo.id });
    }
    if (changed && status === 'failed') await event(client, 'demo.failed', { demoId:demo.id, subject:demo.label, detail:{ error } });
    await settle(client, job, lease, { done:status !== 'provisioning' });
  });
}

async function stop({ db, engine }, job, lease, demo) {
  // Extended (or already handled) since the stop was scheduled.
  if (!['provisioning','ready'].includes(demo.status) || new Date(demo.expires_at) > new Date()) return settle(db, job, lease, { done:true });
  await engine.lifecycle(demo.id, 'suspend');
  await transaction(db, async client => {
    if (!await settle(client, job, lease, { done:true })) return;
    const { rowCount } = await client.query(`UPDATE demos SET status='stopped',stopped_at=now(),
        delete_after=greatest(now(),expires_at)+make_interval(days=>grace_days)
      WHERE id=$1 AND status IN ('provisioning','ready') AND expires_at<=now()`, [demo.id]);
    if (rowCount) await event(client, 'demo.stopped', { demoId:demo.id, subject:demo.host || demo.label });
  });
}

async function resume({ db, engine }, job, lease, demo) {
  if (demo.status !== 'stopped' || new Date(demo.expires_at) <= new Date()) return settle(db, job, lease, { done:true });
  await engine.lifecycle(demo.id, 'resume');
  await transaction(db, async client => {
    if (!await settle(client, job, lease, { done:true })) return;
    const { rowCount } = await client.query(`UPDATE demos SET status='ready',stopped_at=NULL,delete_after=NULL
      WHERE id=$1 AND status='stopped' AND expires_at>now()`, [demo.id]);
    if (rowCount) await event(client, 'demo.resumed', { demoId:demo.id, subject:demo.host || demo.label });
  });
}

// Remove: ask the engine once, then poll the status until it answers 404 (everything gone).
// A create call may still be in flight for a demo deleted right after it was requested, so the
// removal waits for that provisioning attempt and needs two 404 answers a minute apart.
async function remove({ db, engine }, job, lease, demo) {
  if (demo.status === 'deleted') return settle(db, job, lease, { done:true });
  const { rowCount:creating } = await db.query(
    "SELECT 1 FROM jobs WHERE (dedupe_key=$1 OR dedupe_key LIKE $2) AND completed_at IS NULL AND lease_until>now()",
    ['provision:' + demo.id, 'provision:' + demo.id + ':retry:%']);
  if (creating) return settle(db, job, lease, { done:false, delaySeconds:30 });
  let host = demo.host;
  try {
    const current = await engine.status(demo.id);
    host = engineHost(current) || host;
  } catch (failure) {
    if (failure.status !== 404) throw failure;
    if (!job.payload.gone) return settle(db, job, lease, { done:false, delaySeconds:60, payload:{ ...job.payload, gone:true } });
    await transaction(db, async client => {
      if (!await settle(client, job, lease, { done:true })) return;
      const { rowCount } = await client.query(
        "UPDATE demos SET status='deleted',deleted_at=now() WHERE id=$1 AND status='removing'", [demo.id]);
      if (rowCount) await event(client, 'demo.removed', { demoId:demo.id, subject:host || demo.label });
    });
    return;
  }
  if (!job.payload.sent || job.attempts % 20 === 0) {
    if (!host) throw Object.assign(new Error('Demo host unknown.'), { code:'ENOHOST' });
    await engine.remove(demo.id, host);
  }
  await settle(db, job, lease, { done:false, payload:{ ...job.payload, sent:true, gone:false } });
}

async function deliverMail({ db, deliver, origin }, job, lease) {
  let data = job.payload, to = job.payload.email, current = true;
  if (linkKinds[job.kind]) {
    const [table, prefix] = linkKinds[job.kind];
    current = (await db.query(`SELECT 1 FROM ${table} WHERE token_hash=$1 AND expires_at>now()`, [job.dedupe_key.slice(prefix.length)])).rowCount > 0;
  } else if (job.kind === 'invite') {
    current = (await db.query('SELECT 1 FROM admin_invitations WHERE token_hash=$1 AND expires_at>now() AND accepted_at IS NULL AND revoked_at IS NULL',
      [job.dedupe_key.slice(7)])).rowCount > 0;
  } else if (['demo-ready','expiry-warning'].includes(job.kind)) {
    const { rows:[demo] } = await db.query(
      'SELECT d.*,a.email FROM demos d JOIN accounts a ON a.id=d.owner_id WHERE d.id=$1', [job.payload.demoId]);
    current = Boolean(demo) && (job.kind === 'demo-ready' ? demo.status === 'ready' :
      demo.status === 'ready' && demo.expires_at.toISOString() === job.payload.expiresAt);
    if (demo) {
      to = demo.email;
      data = { company:demo.company, host:demo.host, expiresAt:demo.expires_at, graceDays:demo.grace_days };
    }
  }
  if (current) await deliver(to, email(job.kind, data, origin), job.id);
  await db.query("UPDATE jobs SET completed_at=now(),payload='{}',lease_token=NULL,lease_until=NULL,error=NULL WHERE id=$1 AND lease_token=$2", [job.id, lease]);
}

// Run one due job. Returns true when a job was attempted (so the caller loops at once).
export async function workOnce(options) {
  const { db, engine, deliver } = options;
  const lease = randomUUID();
  const kinds = [...(engine ? engineKinds : []), ...(deliver ? mailKinds : [])];
  if (!kinds.length) return false;
  const { rows:[job] } = await db.query(
    `UPDATE jobs SET lease_token=$1,lease_until=now()+interval '90 seconds',attempts=attempts+1
      WHERE id=(SELECT id FROM jobs WHERE kind=ANY($2) AND completed_at IS NULL AND available_at<=now()
        AND (lease_until IS NULL OR lease_until<now()) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING *`, [lease, kinds]);
  if (!job) return false;
  const mail = mailKinds.includes(job.kind);
  try {
    if (mail) await deliverMail(options, job, lease);
    else {
      const { rows:[demo] } = await db.query(
        'SELECT d.*,a.email AS owner_email FROM demos d JOIN accounts a ON a.id=d.owner_id WHERE d.id=$1', [job.payload.demoId]);
      if (!demo) await settle(db, job, lease, { done:true, error:'Demo record unavailable.' });
      else await { provision, stop, resume, remove }[job.kind](options, job, lease, demo);
    }
  } catch (failure) {
    const summary = (mail ? 'Email delivery failed: ' : 'Demo engine call failed: ') + failureSummary(failure);
    console.error('Demos job failed', job.kind, 'attempt', job.attempts, summary);
    // Engine work is retried until it succeeds (removal and stop must eventually happen);
    // provisioning gives up after PROVISION_ATTEMPTS and email after 16 attempts.
    const limit = mail ? 16 : job.kind === 'provision' ? PROVISION_ATTEMPTS : Infinity;
    const terminal = job.attempts >= limit;
    await transaction(db, async client => {
      const { rowCount } = await client.query(`UPDATE jobs SET lease_token=NULL,lease_until=NULL,
          available_at=now()+($3 * interval '1 second'),completed_at=CASE WHEN $4 THEN now() END,
          payload=CASE WHEN $4 AND $6 THEN '{}' ELSE payload END,error=$5
        WHERE id=$1 AND lease_token=$2`, [job.id, lease, Math.min(300, 2 ** Math.min(job.attempts, 9)), terminal, summary, mail]);
      if (rowCount && terminal && job.kind === 'provision') {
        const { rowCount:failed } = await client.query(
          "UPDATE demos SET status='failed',last_error='The demo engine did not answer in time.' WHERE id=$1 AND status IN ('requested','provisioning')",
          [job.payload.demoId]);
        if (failed) await event(client, 'demo.failed', { demoId:job.payload.demoId, detail:{ error:summary } });
      }
    });
  }
  return true;
}

// The expiry timeline: warning email, stop at expiry, delete after the grace period, and the
// one-day removal of test demos. Each step is a deduplicated job, so running it twice is harmless.
export async function sweep(db) {
  return transaction(db, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('odootec_demos.sweep'))");
    let changes = 0;
    const { rows:warn } = await client.query(`UPDATE demos SET warned_at=now()
      WHERE kind='demo' AND status='ready' AND warned_at IS NULL AND warning_days>0
        AND expires_at>now() AND expires_at-make_interval(days=>warning_days)<=now()
      RETURNING id,expires_at,host`);
    for (const demo of warn) {
      await enqueue(client, 'expiry-warning', 'warn:' + demo.id + ':' + demo.expires_at.toISOString(),
        { demoId:demo.id, expiresAt:demo.expires_at.toISOString() });
      await event(client, 'demo.warned', { demoId:demo.id, subject:demo.host });
    }
    // Expired: running demos stop; test demos, failed demos and demos the engine never accepted are removed.
    const { rows:expired } = await client.query(`SELECT id,kind,status,expires_at FROM demos
      WHERE status IN ('requested','provisioning','ready','failed') AND expires_at<=now() FOR UPDATE`);
    for (const demo of expired) {
      if (demo.kind === 'test' || ['requested','failed'].includes(demo.status)) {
        await client.query("UPDATE demos SET status='removing',removing_at=now() WHERE id=$1", [demo.id]);
        await enqueue(client, 'remove', 'remove:' + demo.id, { demoId:demo.id });
        await event(client, 'demo.expired', { demoId:demo.id, detail:{ kind:demo.kind } });
      } else {
        const { rowCount } = await client.query('INSERT INTO jobs(kind,dedupe_key,payload) VALUES ($1,$2,$3) ON CONFLICT (dedupe_key) DO NOTHING',
          ['stop', 'stop:' + demo.id + ':' + demo.expires_at.toISOString(), { demoId:demo.id }]);
        changes += rowCount;
        continue;
      }
      changes++;
    }
    const { rows:grace } = await client.query(`UPDATE demos SET status='removing',removing_at=now()
      WHERE status='stopped' AND delete_after<=now() RETURNING id,host`);
    for (const demo of grace) {
      await enqueue(client, 'remove', 'remove:' + demo.id, { demoId:demo.id });
      await event(client, 'demo.grace-ended', { demoId:demo.id, subject:demo.host });
    }
    return changes + warn.length + grace.length;
  });
}

// Run sweep at most every intervalMs; the worker calls this when the job queue is idle.
export function sweeper(db, intervalMs = 60000) {
  let next = 0;
  return async () => {
    if (Date.now() < next) return false;
    next = Date.now() + intervalMs;
    return (await sweep(db)) > 0;
  };
}
