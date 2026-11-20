// Administrator step log for one subscription: the Store's own jobs (approval, the HMLAB job,
// emails) around the read-only step log the portal serves at /managed-saas/{id}/steps.
// Job errors are already short codes (jobs.mjs failureSummary); HMLAB steps are re-validated here
// so only known fields, statuses, ISO times and short single-line text reach the browser.

const statuses = new Set(['pending', 'running', 'done', 'failed']);
const iso = value => value instanceof Date ? value.toISOString() :
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
const line = (value, max = 300) => typeof value === 'string' && value.trim() ? value.split('\n')[0].trim().slice(0, max) : undefined;
const step = (key, label, status, startedAt, finishedAt, extra = {}) =>
  ({ key, label, status, startedAt: iso(startedAt), finishedAt: ['done', 'failed'].includes(status) ? iso(finishedAt) : null, ...extra });

function cleanStep(input, depth = 0) {
  if (!input || typeof input !== 'object' || typeof input.key !== 'string' || typeof input.label !== 'string' || !statuses.has(input.status)) return null;
  return { key: 'hmlab:' + input.key.slice(0, 80), label: input.label.slice(0, 80), status: input.status,
    startedAt: iso(input.startedAt), finishedAt: iso(input.finishedAt),
    ...(line(input.detail) && { detail: line(input.detail) }), ...(input.status === 'failed' && line(input.error) && { error: line(input.error) }),
    ...(depth === 0 && Array.isArray(input.steps) && { steps: input.steps.slice(0, 40).map(child => cleanStep(child, 1)).filter(Boolean) }) };
}
// HMLAB's retry state and history, re-validated like the steps.
export function cleanRetry(body) {
  const retry = body?.retry;
  return {
    retry: retry && typeof retry === 'object' && ['retryable', 'needs-admin'].includes(retry.kind) ? {
      kind: retry.kind, retries: Number.isInteger(retry.retries) ? Math.max(0, Math.min(retry.retries, 99)) : 0,
      max: Number.isInteger(retry.max) ? retry.max : 3, nextAt: iso(retry.nextAt), available: retry.available === true, release: retry.release === true } : null,
    retries: (Array.isArray(body?.retries) ? body.retries : []).slice(-20).filter(item => iso(item?.at))
      .map(item => ({ at: item.at, automatic: item.automatic === true, mode: item.mode === 'release' ? 'release' : 'same' }))
  };
}
export function cleanSections(body) {
  if (!body || !Array.isArray(body.sections)) return null;
  return body.sections.slice(0, 6).filter(section => section && typeof section.key === 'string' && typeof section.label === 'string')
    .map(section => ({ key: 'hmlab:' + section.key.slice(0, 40), label: section.label.slice(0, 80), source: 'hmlab',
      steps: (Array.isArray(section.steps) ? section.steps : []).slice(0, 30).map(child => cleanStep(child)).filter(Boolean) }));
}

// A queue job as a step: finished, failed for good, or still trying (with its attempt count and last error).
function jobStep(key, label, job, startedAt, waiting = 'Queued') {
  if (!job) return step(key, label, 'pending', null, null);
  if (job.completed_at && !job.error) return step(key, label, 'done', startedAt, job.completed_at);
  if (job.completed_at) return step(key, label, 'failed', startedAt, job.completed_at, { error: line(job.error) || 'The job stopped retrying.',
    detail: 'Gave up after ' + job.attempts + ' attempt' + (job.attempts === 1 ? '' : 's') });
  return step(key, label, 'running', startedAt, null, { detail: job.error
    ? 'Retrying (attempt ' + job.attempts + '): ' + line(job.error, 160) : job.attempts ? 'Attempt ' + job.attempts : waiting,
  ...(job.available_at && { nextAttemptAt: iso(job.available_at) }) });
}

export function storeSteps(row, jobs, hmlab) {
  const job = prefix => jobs.filter(item => item.dedupe_key.startsWith(prefix)).sort((a, b) =>
    String(b.dedupe_key).localeCompare(String(a.dedupe_key)))[0];
  const provision = job('provision:');
  const reserved = hmlab?.sections?.[0]?.steps?.[0];
  const restore = Boolean(row.restore_source_id);
  const before = [
    step('request', restore ? 'Restore requested' : 'Request received', 'done', row.requested_at, row.requested_at),
    ...(!restore ? [jobStep('receipt-email', 'Receipt email', job('received:'), row.requested_at)] : []),
    row.status === 'declined' ? step('approval', 'Declined by administrator', 'done', row.requested_at, row.reviewed_at)
      : step('approval', 'Approved by administrator', row.reviewed_at ? 'done' : 'running', row.requested_at, row.reviewed_at,
        row.reviewed_at ? {} : { detail: 'Waiting for an administrator decision.' })
  ];
  if (row.reviewed_at && row.status !== 'declined') {
    const hmlabFailed = hmlab?.sections?.some(section => section.steps.some(item => item.status === 'failed'));
    let jobLog = jobStep('provision-job', 'Provisioning job', provision, row.reviewed_at);
    if (jobLog.status === 'running' && !provision.error && provision.attempts)
      jobLog.detail = 'Checked HMLAB ' + provision.attempts + ' time' + (provision.attempts === 1 ? '' : 's');
    // HMLAB's own step says where it broke; the job only stopped checking.
    if (jobLog.status === 'failed' && row.instance_id && hmlabFailed) {
      const { error: _echo, ...rest } = jobLog;
      jobLog = { ...rest, detail: 'Stopped after ' + provision.attempts + ' checks: HMLAB reported a failed step.' };
    }
    before.push(jobLog);
    before.push(row.instance_id
      ? step('hmlab-call', 'HMLAB accepted the order', 'done', row.reviewed_at, reserved?.finishedAt || reserved?.startedAt || row.reviewed_at,
        { detail: row.instance_id })
      : step('hmlab-call', 'HMLAB accepted the order', jobLog.status === 'failed' ? 'failed' : 'running', row.reviewed_at, provision?.completed_at,
        jobLog.status === 'failed' ? { error: jobLog.error } : provision?.error ? { detail: jobLog.detail } : { detail: 'Calling the HMLAB managed SaaS API.' }));
  }
  const after = [];
  if (row.instance_id) {
    if (row.ready_at || row.status === 'provisioning') after.push(step('store-ready', 'Marked ready in the Store', row.ready_at ? 'done' : 'pending', row.ready_at, row.ready_at));
    if (row.ready_at || job('ready:')) after.push(jobStep('access-email', 'Access email', job('ready:'), row.ready_at));
    const access = job('odoo-access:');
    if (access) after.push(jobStep('odoo-access-email', 'Latest Odoo access reset email', access, row.access_reset_at));
    for (const [prefix, label] of [['retirement:', 'Retirement tracking job'], ['deletion:', 'Deletion tracking job']]) {
      const item = job(prefix);
      if (item) after.push(jobStep(prefix.slice(0, -1) + '-job', label, item, null, 'Waiting for HMLAB'));
    }
  }
  // The Store's own failure record wins when HMLAB never accepted the order.
  return [
    { key: 'store', label: 'Store', source: 'store', steps: before },
    ...(hmlab?.sections || []),
    ...(after.length ? [{ key: 'delivery', label: 'Store delivery', source: 'store', steps: after }] : [])
  ];
}

export function registerProvisioningSteps(app, { db, provider, account, admin, error, uuid, transaction }) {
  app.post('/api/admin/subscriptions/:id/retry', account, admin, async (req, res) => {
    const mode = req.body?.mode;
    if (!uuid.test(req.params.id) || !['same', 'release'].includes(mode)) return error(res, 422, 'Choose Retry or Retry with the current release.');
    const { rows: [row] } = await db.query('SELECT id,status,instance_id FROM subscriptions WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
    if (!row) return error(res, 404, 'Subscription unavailable.');
    if (row.status !== 'failed') return error(res, 409, 'Only a failed subscription can be retried.');
    if (row.instance_id) {
      if (row.instance_id !== 'managed-' + row.id || !provider?.retry) return error(res, 409, 'This subscription has no managed HMLAB deployment.');
      try { await provider.retry(row.instance_id, mode); }
      catch (failure) {
        if ([404, 409, 422].includes(failure?.status) && typeof failure.detail === 'string') return error(res, 409, failure.detail.split('\n')[0].slice(0, 200));
        return error(res, 502, 'HMLAB could not start the retry. Try again shortly.');
      }
    } else if (mode === 'release') return error(res, 409, 'HMLAB never accepted this order; retry it as it is.');
    // The Store's job polls HMLAB again; the customer gets the usual access email when it is ready.
    await transaction(db, async client => {
      await client.query("UPDATE subscriptions SET status='provisioning',ready_at=NULL WHERE id=$1 AND status='failed'", [row.id]);
      await client.query(`UPDATE jobs SET completed_at=NULL,attempts=0,error=NULL,available_at=now(),lease_token=NULL,lease_until=NULL
        WHERE dedupe_key='provision:'||$1`, [row.id]);
    });
    console.log('Store: provisioning retry requested', mode, row.id);
    res.status(202).json({ status: 'provisioning' });
  });

  app.get('/api/admin/subscriptions/:id/steps', account, admin, async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Subscription unavailable.');
    const { rows: [row] } = await db.query(
      `SELECT id,status,requested_at,reviewed_at,ready_at,instance_id,restore_source_id,access_reset_at
         FROM subscriptions WHERE id=$1`, [req.params.id]);
    if (!row) return error(res, 404, 'Subscription unavailable.');
    const { rows: jobs } = await db.query(
      `SELECT kind,dedupe_key,attempts,completed_at,available_at,error FROM jobs
        WHERE dedupe_key IN ('provision:'||$1,'received:'||$1,'ready:'||$1,'retirement:'||$1,'deletion:'||$1)
           OR dedupe_key LIKE 'odoo-access:'||$1||':%'`, [row.id]);
    let hmlab = null, hmlabError = null, recovery = { retry: null, retries: [] };
    if (row.instance_id === 'managed-' + row.id && provider?.steps) {
      try {
        const body = await provider.steps(row.instance_id);
        hmlab = { sections: cleanSections(body) };
        if (!hmlab.sections) throw Error('shape');
        recovery = cleanRetry(body);
      }
      catch (failure) {
        hmlab = null;
        hmlabError = failure?.status === 404 ? 'HMLAB has no step log for this subscription yet.' : 'The HMLAB step log is temporarily unavailable.';
      }
    }
    const sections = storeSteps(row, jobs, hmlab);
    const all = sections.flatMap(section => section.steps);
    // An administrator can retry a failed order: through HMLAB once it accepted the order, otherwise
    // by restarting the Store's own job.
    const canRetry = row.status === 'failed' && (!row.instance_id ? true : Boolean(recovery.retry?.available));
    res.json({ status: row.status, checkedAt: new Date().toISOString(), hmlabError, sections, ...recovery,
      actions: { retry: canRetry, release: canRetry && Boolean(recovery.retry?.release) },
      running: all.some(item => item.status === 'running' || item.steps?.some(child => child.status === 'running')) });
  });
}
