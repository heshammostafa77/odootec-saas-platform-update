import { randomUUID } from 'node:crypto';
import { enqueue, transaction } from './db.mjs';
import { safeInstanceUrl } from './hmlab.mjs';
import { email } from './mail.mjs';
import { tenantAccessToken } from './tenant-access.mjs';

const licenceKinds = ['licence-warning','licence-expiry','licence-suspended'];
export const mailKinds = ['received','ready','reset','verify','exists','invite','admin-alert','odoo-access',...licenceKinds];

// A short, safe description of a failure for the log and jobs.error: error codes only, never
// recipients, links, tokens or server replies (which can echo addresses).
export function failureSummary(failure) {
  const safe = value => value !== undefined && value !== null && /^[\w.-]{1,40}$/.test(String(value));
  const parts = [failure?.code, failure?.responseCode, failure?.status].filter(safe);
  return parts.length ? parts.join(' ') : safe(failure?.name) ? failure.name : 'unknown';
}

// Every administrator gets an email when provisioning stops and needs a person (one line of reason).
export async function alertAdmins(client, request, reason) {
  const { rows } = await client.query("SELECT email FROM accounts WHERE role='admin'");
  const company = request.company || (await client.query(
    'SELECT coalesce(s.company_name,a.company) AS company FROM subscriptions s JOIN accounts a ON a.id=s.account_id WHERE s.id=$1',[request.id])).rows[0]?.company;
  const line = reason ? String(reason).split('\n')[0].slice(0,300) : null;
  const at = Date.now();
  for (const { email } of rows) await enqueue(client,'admin-alert','admin-alert:provisioning:'+request.id+':'+at+':'+email,
    { email, action:'provisioning', company:company || null, reason:line, subscriptionId:request.id });
}

export async function workOnce({ db, provider, deliver, origin, tenantAccessKey }) {
  const lease = randomUUID();
  const kinds = [...(provider ? ['provision'] : []), ...(provider?.retirement ? ['retirement'] : []), ...(deliver ? mailKinds : [])];
  if (!kinds.length) return false;
  const { rows:[job] } = await db.query(
    `UPDATE jobs SET lease_token=$1,lease_until=now()+interval '90 seconds',attempts=attempts+1
      WHERE id=(SELECT id FROM jobs WHERE kind=ANY($2) AND completed_at IS NULL AND available_at<=now()
        AND (lease_until IS NULL OR lease_until<now()) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING *`, [lease,kinds]);
  if (!job) return false;
  const managed = job.kind === 'provision' && job.payload.managed === true;
  // Errors reaching HMLAB give up after maxAttempts (about 4 hours with backoff). While HMLAB reports
  // progress, or a failure it will retry on its own, the job keeps waiting: HMLAB owns the deadlines.
  const maxAttempts = managed ? 60 : 16;
  const maxPolls = 720;
  let awaitingRestoreReservation = false;
  try {
    const { rows:[request] } = ['reset','verify','exists','invite','admin-alert'].includes(job.kind) ? {rows:[job.payload]} : await db.query(
      'SELECT s.*,a.email,coalesce(s.company_name,a.company) AS company FROM subscriptions s JOIN accounts a ON a.id=s.account_id WHERE s.id=$1',
      [job.payload.subscriptionId]);
    if (!request) throw new Error('Subscription record unavailable.');
    if (job.kind === 'retirement') {
      if (request.instance_id!=='managed-'+request.id) throw Error('Invalid retirement identity.');
      const {retirement}=await provider.retirement(request.instance_id);
      // A deletion job (payload.purge) waits for HMLAB to finish pruning backups before hiding the subscription.
      const purge=job.payload.purge ? retirement?.purge : null;
      const finished=job.payload.purge ? ['done','failed'].includes(purge?.phase) || (!purge && job.attempts>=3) :
        retirement?.phase==='retired' || (!['deleting','discarding'].includes(retirement?.phase) && job.attempts>=3);
      await transaction(db,async client=>{
        const {rowCount}=await client.query(`UPDATE jobs SET
          completed_at=CASE WHEN $3 THEN now() ELSE NULL END,available_at=now()+interval '30 seconds',
          lease_token=NULL,lease_until=NULL,error=NULL WHERE id=$1 AND lease_token=$2`,
          [job.id,lease,finished]);
        if (rowCount && !job.payload.purge && retirement?.phase==='retired') await client.query(
          "UPDATE subscriptions SET status='retired' WHERE id=$1 AND instance_id=$2 AND status IN ('ready','failed')",[request.id,request.instance_id]);
        if (rowCount && purge?.phase==='done') await client.query(
          "UPDATE subscriptions SET deleted_at=now(),deleted_by=$3 WHERE id=$1 AND instance_id=$2 AND status='retired' AND deleted_at IS NULL",
          [request.id,request.instance_id,job.payload.adminId || null]);
      });
    } else if (job.kind === 'provision') {
      if (!managed) throw new Error('The legacy pilot provider has been retired.');
      const restoring=Boolean(request.restore_source_id);
      awaitingRestoreReservation=restoring && !request.instance_id;
      const instance = request.instance_id ? await provider.status(request.instance_id) : restoring ?
        await provider.restore('managed-'+request.restore_source_id,{
          action:'start',id:request.id,backupId:request.restore_backup_id,odooSubdomain:request.odoo_subdomain,
          company:job.payload.company,customerEmail:request.email,seats:request.seats,term:request.term
        }) : await provider.provision({
        id:request.id, template:request.template, company:request.company, customerEmail:request.email, seats:request.seats, term:request.term,
        ...(managed && request.odoo_subdomain && {odooSubdomain:request.odoo_subdomain})
      });
      if (typeof instance.id !== 'string' || !/^[\w.-]{1,120}$/.test(instance.id) ||
          (managed && instance.id !== 'managed-' + request.id) ||
          (!managed && instance.id.startsWith('managed-')) ||
          (request.instance_id && request.instance_id !== instance.id) ||
          !['queued','provisioning','ready','failed'].includes(instance.status)) throw new Error('Invalid provisioning response.');
      const url = safeInstanceUrl(instance.url);
      if (instance.status === 'ready' && !url) throw new Error('Ready instance URL is invalid.');
      await transaction(db, async client => {
        const { rows } = await client.query('SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 FOR UPDATE',[job.id,lease]);
        if (!rows.length) return;
        // A verified restore can wait indefinitely for the administrator's activation decision.
        const pending = (['queued','provisioning'].includes(instance.status) || instance.status==='failed' && instance.retrying===true) &&
          (job.attempts < maxPolls || restoring);
        const status = pending ? 'provisioning' : instance.status === 'ready' ? 'ready' : 'failed';
        await client.query(
          `UPDATE subscriptions SET instance_id=$2,status=$3,instance_url=$4,
           ready_at=CASE WHEN $3='ready' THEN now() ELSE NULL END WHERE id=$1`,
          [request.id,instance.id,status,status==='ready'?url:null]);
        if (status==='ready') await enqueue(client,'ready','ready:'+request.id,{subscriptionId:request.id});
        if (status==='failed') await alertAdmins(client,request,typeof instance.error==='string' ? instance.error : null);
        await client.query(`UPDATE jobs SET completed_at=CASE WHEN $2 THEN NULL ELSE now() END,
           available_at=now()+interval '30 seconds',lease_token=NULL,lease_until=NULL,
           error=CASE WHEN $3 THEN 'Provisioning did not complete' ELSE NULL END WHERE id=$1`,
          [job.id,pending,status==='failed']);
      });
    } else {
      // Reset and verification links are only sent while their token is still usable.
      const currentReset = job.kind === 'reset' ? (await db.query(
        "SELECT 1 FROM password_resets WHERE token_hash=$1 AND expires_at>now()", [job.dedupe_key.slice(6)])).rowCount :
        job.kind === 'verify' ? (await db.query(
        "SELECT 1 FROM pending_signups WHERE token_hash=$1 AND expires_at>now()", [job.dedupe_key.slice(7)])).rowCount :
        job.kind === 'invite' ? (await db.query(
        'SELECT 1 FROM admin_invitations WHERE token_hash=$1 AND expires_at>now() AND accepted_at IS NULL AND revoked_at IS NULL',
        [job.dedupe_key.slice(7)])).rowCount :
        // Licence emails: only for a live subscription whose violation is still at this stage.
        // An Odoo access email only for the latest reset of a live subscription.
        job.kind === 'odoo-access' ? request.status==='ready' && !request.deleted_at &&
          request.access_reset_at?.toISOString?.() === job.payload.resetAt :
        licenceKinds.includes(job.kind) ? request.status==='ready' && !request.deleted_at && (await db.query(
        'SELECT 1 FROM licence_violations WHERE id=$1 AND subscription_id=$2 AND state=$3',
        [job.payload.violationId,request.id,job.kind==='licence-suspended'?'suspended':'open'])).rowCount : true;
      const accessToken = ['ready','odoo-access'].includes(job.kind) ? tenantAccessToken(tenantAccessKey, request) : null;
      if (currentReset && (job.kind!=='ready' || request.status==='ready')) await deliver(request.email,email(job.kind,{...request,accessToken,...(licenceKinds.includes(job.kind) && job.payload)},origin),job.id);
      await db.query("UPDATE jobs SET completed_at=now(),payload='{}',lease_token=NULL,lease_until=NULL,error=NULL WHERE id=$1 AND lease_token=$2",[job.id,lease]);
    }
  } catch (failure) {
    const mail = mailKinds.includes(job.kind);
    const summary = (mail ? 'Email delivery failed: ' : 'Delivery or provisioning attempt failed: ') + failureSummary(failure);
    console.error('Store job failed', job.kind, 'attempt', job.attempts, summary);
    await transaction(db, async client => {
      // HMLAB refusing a new order (422: invalid, or its approved template no longer matches the release) is permanent:
      // retrying for hours only delays the administrator alert (provisioning drill, 2026-11-30).
      const refused = job.kind==='provision' && !job.payload.restore && failure?.status===422;
      const terminal = job.kind!=='retirement' && ((!job.payload.restore || awaitingRestoreReservation) && job.attempts >= maxAttempts ||
        job.kind==='provision' && job.payload.restore && [404,422].includes(failure?.status) || refused);
      const { rowCount } = await client.query(`UPDATE jobs SET lease_token=NULL,lease_until=NULL,
        available_at=now()+($3 * interval '1 second'),completed_at=CASE WHEN $4 THEN now() END,
        payload=CASE WHEN $4 AND kind IN ('reset','verify','exists','invite','admin-alert') THEN '{}' ELSE payload END,error=$5
        WHERE id=$1 AND lease_token=$2`, [job.id,lease,Math.min(300,2**job.attempts),terminal,summary]);
      if (rowCount && terminal) console.error('Store job gave up', job.kind, 'after', job.attempts, 'attempts');
      if (rowCount && terminal && job.kind==='provision') {
        const {rowCount:failed} = await client.query(
          "UPDATE subscriptions SET status='failed' WHERE id=$1 AND status='provisioning'",[job.payload.subscriptionId]);
        if (failed) await alertAdmins(client,{id:job.payload.subscriptionId,company:job.payload.company},refused
          ? 'HMLAB refused the order ('+failureSummary(failure)+'). Check the package in Portal SaaS Packages, then delete this request in Store Admin and ask the customer to order again.'
          : 'HMLAB could not be reached ('+failureSummary(failure)+').');
      }
    });
  }
  return true;
}
