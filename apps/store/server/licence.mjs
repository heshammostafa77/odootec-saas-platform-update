// Licence enforcement for managed SaaS subscriptions (docs/LICENCE-ENFORCEMENT.md).
// The sweep observes one ready subscription at a time: billable Odoo users (portal /users) and the
// lifecycle (suspended, expired, expiresAt). In "enforce" mode it opens a violation when users exceed
// seats or the end date is near, emails each stage once, clears the violation when the customer fixes
// it, and suspends through the lifecycle API once the grace deadline passes. "monitor" only records.
import { enqueue, transaction } from './db.mjs';

export const GRACE_DAYS = 7;
export const EXPIRY_NOTICE_DAYS = [14, 7, 1];
const day = 86400_000;
// Database values arrive as Date objects; Date.parse(Date) would drop the milliseconds.
const time = value => new Date(value).getTime();
const managedReady = "s.status='ready' AND s.deleted_at IS NULL AND s.instance_id='managed-'||s.id";

export const licenceMode = value => ['off', 'monitor', 'enforce'].includes(value) ? value : 'monitor';

// Which expiry notice is due: the smallest lead time not yet passed (14 → 7 → 1 days).
export function expiryStage(expiresAt, now) {
  const left = time(expiresAt) - now;
  if (!(left > 0)) return null;
  return [...EXPIRY_NOTICE_DAYS].sort((a, b) => a - b).find(days => left <= days * day) ?? null;
}

export function licenceSweep({ db, provider, mode = 'monitor', intervalMinutes = 60, now = () => Date.now() }) {
  mode = licenceMode(mode);
  let housekeptAt = 0;
  async function housekeeping() {
    if (now() - housekeptAt < 60_000) return;
    housekeptAt = now();
    // Retired, deleted or no-longer-ready subscriptions never keep a violation (and so get no email).
    await db.query(`UPDATE licence_violations v SET state='cleared',closed_at=now(),closed_reason='retired'
      FROM subscriptions s WHERE s.id=v.subscription_id AND v.state<>'cleared' AND NOT (${managedReady})`);
    await db.query(`INSERT INTO licence_checks(subscription_id) SELECT s.id FROM subscriptions s WHERE ${managedReady}
      ON CONFLICT DO NOTHING`);
  }

  async function observe(instanceId) {
    let lifecycle = null, activeUsers = null;
    try {
      const value = await provider.lifecycle(instanceId);
      if (value && typeof value === 'object') lifecycle = {
        suspended: value.suspended === true, expired: value.expired === true,
        expiresAt: typeof value.expiresAt === 'string' && Number.isFinite(Date.parse(value.expiresAt)) ? new Date(value.expiresAt).toISOString() : null
      };
    } catch { /* recorded as an error below; nothing from the response is logged */ }
    try {
      const value = await provider.users(instanceId);
      if (Number.isSafeInteger(value?.activeUsers) && value.activeUsers >= 0 && value.activeUsers <= 100000) activeUsers = value.activeUsers;
    } catch { /* same */ }
    return { lifecycle, activeUsers };
  }

  // Returns true when a subscription was checked, so the worker keeps going without sleeping.
  return async function licenceOnce() {
    if (mode === 'off' || !provider?.users || !provider?.lifecycle) return false;
    await housekeeping();
    // Due: not checked within the interval, or an open violation whose deadline passed (retried every 5 minutes).
    const { rows: [due] } = await db.query(`UPDATE licence_checks c SET lease_until=now()+interval '2 minutes'
      WHERE c.subscription_id=(SELECT c2.subscription_id FROM licence_checks c2 JOIN subscriptions s ON s.id=c2.subscription_id
        WHERE ${managedReady} AND (c2.lease_until IS NULL OR c2.lease_until<now())
          AND (c2.checked_at IS NULL OR c2.checked_at<now()-$1*interval '1 minute' OR (c2.checked_at<now()-interval '5 minutes' AND EXISTS (
            SELECT 1 FROM licence_violations v WHERE v.subscription_id=s.id AND v.state='open' AND v.deadline<=now())))
        ORDER BY c2.checked_at NULLS FIRST LIMIT 1 FOR UPDATE OF c2 SKIP LOCKED)
      RETURNING c.subscription_id`, [intervalMinutes]);
    if (!due) return false;
    const id = due.subscription_id;
    const instanceId = 'managed-' + id;
    const { lifecycle, activeUsers } = await observe(instanceId);
    const failed = [...(lifecycle ? [] : ['lifecycle']), ...(activeUsers === null ? ['users'] : [])].join(',') || null;

    const suspend = await transaction(db, async client => {
      await client.query(`UPDATE licence_checks SET checked_at=now(),lease_until=NULL,error=$2,
          active_users=CASE WHEN $3::int IS NULL THEN active_users ELSE $3 END,
          users_checked_at=CASE WHEN $3::int IS NULL THEN users_checked_at ELSE now() END,
          expires_at=CASE WHEN $4 THEN $5::timestamptz ELSE expires_at END,
          suspended=CASE WHEN $4 THEN $6 ELSE suspended END
        WHERE subscription_id=$1`, [id, failed, activeUsers, Boolean(lifecycle), lifecycle?.expiresAt ?? null, lifecycle?.suspended ?? null]);
      if (mode !== 'enforce') return [];
      const { rows: [sub] } = await client.query(`SELECT s.id,s.seats FROM subscriptions s WHERE s.id=$1 AND ${managedReady} FOR UPDATE`, [id]);
      if (!sub) return [];
      const { rows: current } = await client.query("SELECT * FROM licence_violations WHERE subscription_id=$1 AND state<>'cleared' FOR UPDATE", [id]);
      const close = (v, reason) => client.query("UPDATE licence_violations SET state='cleared',closed_at=now(),closed_reason=$2 WHERE id=$1", [v.id, reason]);
      // Grace counts from the first warning (database clock): a week, and for expiry never before the end date.
      const open = async (reason, fields) => {
        const { rows: [v] } = await client.query(`INSERT INTO licence_violations(subscription_id,reason,deadline,active_users,seats,expires_at)
          VALUES ($1,$2,greatest(coalesce($5::timestamptz,now()),now()+$6*interval '1 day'),$3,$4,$5) RETURNING *`,
          [id, reason, fields.activeUsers ?? null, sub.seats, fields.expiresAt ?? null, GRACE_DAYS]);
        return v;
      };
      const at = now();
      // A licence suspension lifted outside the sweep (an administrator resumed) closes that violation.
      for (const v of current.filter(v => v.state === 'suspended')) if (lifecycle && !lifecycle.suspended) await close(v, 'resumed');
      const live = current.filter(v => v.state !== 'suspended' || !lifecycle || lifecycle.suspended);
      // An administrator's own suspension is respected: no new warnings while it lasts.
      const manual = lifecycle?.suspended && !live.some(v => v.state === 'suspended');
      let seats = live.find(v => v.reason === 'seats');
      let expiry = live.find(v => v.reason === 'expiry');

      if (activeUsers !== null) {
        const over = activeUsers > sub.seats;
        if (seats?.state === 'open' && !over) { await close(seats, 'fixed'); seats = null; }
        else if (seats?.state === 'open') await client.query('UPDATE licence_violations SET active_users=$2,seats=$3 WHERE id=$1', [seats.id, activeUsers, sub.seats]);
        else if (!seats && over && !manual) {
          seats = await open('seats', { activeUsers });
          await enqueue(client, 'licence-warning', 'licence-warning:' + seats.id, {
            subscriptionId: id, violationId: seats.id, reason: 'seats', activeUsers, seats: sub.seats, deadline: seats.deadline.toISOString() });
        }
      }
      if (lifecycle?.expiresAt) {
        const expiresAt = time(lifecycle.expiresAt);
        if (expiry?.state === 'open' && expiresAt > time(expiry.expires_at) && !lifecycle.expired) { await close(expiry, 'renewed'); expiry = null; }
        if (!expiry && !manual && expiresAt - at <= EXPIRY_NOTICE_DAYS[0] * day) {
          expiry = await open('expiry', { expiresAt: lifecycle.expiresAt });
        }
        const stage = expiry?.state === 'open' && expiryStage(expiry.expires_at, at);
        if (stage) await enqueue(client, 'licence-expiry', 'licence-expiry:' + expiry.id + ':' + stage, {
          subscriptionId: id, violationId: expiry.id, reason: 'expiry', days: stage,
          expiresAt: new Date(expiry.expires_at).toISOString(), deadline: new Date(expiry.deadline).toISOString() });
      }
      // Deadline passed and still in breach (fresh observation only; a failed check never suspends).
      const breached = [
        seats?.state === 'open' && activeUsers !== null && activeUsers > sub.seats && seats,
        expiry?.state === 'open' && lifecycle && (lifecycle.expired || time(expiry.expires_at) <= at) && expiry
      ].filter(v => v && time(v.deadline) <= at);
      return lifecycle ? breached.map(v => ({ ...v, activeUsers })) : [];
    });
    if (!suspend.length) return true;

    try {
      if (!lifecycle.suspended) await provider.lifecycle(instanceId, 'suspend');
    } catch {
      await db.query("UPDATE licence_checks SET error='suspend' WHERE subscription_id=$1", [id]);
      return true;
    }
    await transaction(db, async client => {
      for (const v of suspend) {
        const { rowCount } = await client.query(
          "UPDATE licence_violations SET state='suspended',suspended_at=now() WHERE id=$1 AND state='open'", [v.id]);
        if (rowCount) await enqueue(client, 'licence-suspended', 'licence-suspended:' + v.id, {
          subscriptionId: id, violationId: v.id, reason: v.reason, activeUsers: v.activeUsers ?? v.active_users, seats: v.seats,
          expiresAt: v.expires_at && new Date(v.expires_at).toISOString(), deadline: new Date(v.deadline).toISOString() });
      }
      await client.query('UPDATE licence_checks SET suspended=true WHERE subscription_id=$1', [id]);
    });
    return true;
  };
}

// Administrator override: move the deadline of the open violations later (never earlier than now).
export async function extendGrace(db, subscriptionId, adminId, days) {
  const { rows } = await db.query(`UPDATE licence_violations SET deadline=greatest(deadline,now())+$3*interval '1 day',
      extended_by=$2,extended_at=now() WHERE subscription_id=$1 AND state='open' RETURNING reason,deadline`, [subscriptionId, adminId, days]);
  return rows;
}

// Resuming a subscription (administrator) lifts its licence suspension; a breach that persists
// opens a new violation with a new warning and grace period on the next check.
export async function clearLicenceSuspension(db, subscriptionId) {
  await db.query("UPDATE licence_violations SET state='cleared',closed_at=now(),closed_reason='resumed' WHERE subscription_id=$1 AND state='suspended'", [subscriptionId]);
  await db.query('UPDATE licence_checks SET suspended=false WHERE subscription_id=$1', [subscriptionId]);
}

// Columns shared by the customer and administrator subscription lists (alias s, LEFT JOIN licence_checks lc).
export const licenceColumns = `lc.active_users, lc.users_checked_at, lc.expires_at,
  (SELECT coalesce(json_agg(json_build_object('reason',v.reason,'state',v.state,'deadline',v.deadline,'openedAt',v.opened_at,
     'activeUsers',v.active_users,'seats',v.seats,'expiresAt',v.expires_at,'extendedAt',v.extended_at) ORDER BY v.reason),'[]'::json)
   FROM licence_violations v WHERE v.subscription_id=s.id AND v.state<>'cleared') AS licence_violations`;
