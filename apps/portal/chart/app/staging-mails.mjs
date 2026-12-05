// Mails (Staging): a neutralized Staging database never sends mail. Odoo still writes every outgoing message to its
// own queue (mail_mail, joined to mail_message) and keeps it there with state "exception" or "outgoing". This reads
// that queue read-only from the environment's own PostgreSQL primary, so people can see what Staging would have sent
// (invitations, password resets, quotations) without any SMTP service. Production is never read here.
import { psqlRead } from './tenant-users.mjs';
import { databaseClusterPath, environmentTarget } from './shared-database.mjs';

export const MAIL_LIST_LIMIT = 100;
const BODY_LIMIT = 200000;

// Without the mail module there is no queue (and the list query would not even parse), so this is asked first.
export const MAIL_INSTALLED_QUERY = "SELECT to_regclass('public.mail_mail') IS NOT NULL AND to_regclass('public.mail_message') IS NOT NULL";

// One line of JSON (psqlRead keeps psql's last line). to_jsonb()->> reads columns that differ between Odoo 10 and 20
// (failure_reason) without failing when one is missing.
export function mailListQuery() {
  return "SELECT jsonb_build_object('installed',true,'total',(SELECT count(*) FROM mail_mail),'mails',coalesce(jsonb_agg(r ORDER BY r.id DESC),'[]'::jsonb))::text FROM (" +
    "SELECT mm.id, mm.state, coalesce(msg.date, mm.create_date) AS date, coalesce(nullif(msg.email_from,''), (SELECT coalesce(nullif(p.email,''), p.name) FROM res_partner p WHERE p.id=msg.author_id)) AS sender, msg.subject::text AS subject, " +
    "concat_ws(', ', nullif(mm.email_to,''), (SELECT string_agg(p.email, ', ') FROM mail_mail_res_partner_rel x JOIN res_partner p ON p.id=x.res_partner_id WHERE x.mail_mail_id=mm.id)) AS recipients, " +
    "nullif(mm.email_cc,'') AS cc, to_jsonb(mm)->>'failure_reason' AS failure, msg.model, msg.res_id, " +
    "(SELECT coalesce(jsonb_agg(a.name ORDER BY a.id),'[]'::jsonb) FROM message_attachment_rel x JOIN ir_attachment a ON a.id=x.attachment_id WHERE x.message_id=msg.id) AS attachments " +
    "FROM mail_mail mm JOIN mail_message msg ON msg.id=mm.mail_message_id ORDER BY mm.id DESC LIMIT " + MAIL_LIST_LIMIT + ") r";
}

export function mailBodyQuery(id) {
  return "SELECT jsonb_build_object('id',mm.id,'body',left(coalesce(nullif(mm.body_html,''),msg.body::text,''), " + BODY_LIMIT + "))::text " +
    "FROM mail_mail mm JOIN mail_message msg ON msg.id=mm.mail_message_id WHERE mm.id=" + Number(id);
}

const text = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
export function parseMailList(line) {
  let data;
  try { data = JSON.parse(line); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  if (!Array.isArray(data.mails)) return null;
  return {installed: true, total: Number.isSafeInteger(data.total) ? data.total : data.mails.length,
    mails: data.mails.flatMap(m => Number.isSafeInteger(m?.id) && m.id > 0 ? [{id: m.id, state: text(m.state, 20), date: text(m.date, 40),
      from: text(m.sender, 500), to: text(m.recipients, 2000), cc: text(m.cc, 2000), subject: text(m.subject, 500), failure: text(m.failure, 500),
      model: text(m.model, 128), resId: Number.isSafeInteger(m.res_id) ? m.res_id : null,
      attachments: Array.isArray(m.attachments) ? m.attachments.filter(a => typeof a === 'string').map(a => a.slice(0, 255)).slice(0, 50) : []}] : [])
      .slice(0, MAIL_LIST_LIMIT)};
}

// pilot: a Staging environment {workloadNamespace, project}. Returns [status, body].
export function stagingMails({ kubernetes, read = psqlRead }) {
  async function primary(pilot) {
    const cluster = await kubernetes(databaseClusterPath(pilot.workloadNamespace, environmentTarget(pilot)));
    const name = cluster.status === 200 && cluster.data?.status?.currentPrimary;
    return name && /^[a-z0-9][a-z0-9.-]{0,252}$/.test(name) ? name : null;
  }
  return async (pilot, id) => {
    const pod = await primary(pilot), database = environmentTarget(pilot).name;
    if (!pod) return [409, {error: 'The Staging database is unavailable. Start the environment and try again.'}];
    if (id !== undefined && id !== null) {
      if (!/^[1-9][0-9]{0,9}$/.test(String(id))) return [400, {error: 'Invalid mail.'}];
      let body;
      try { body = JSON.parse(await read(pilot.workloadNamespace, pod, mailBodyQuery(id), BODY_LIMIT * 2 + 4096, database) ?? ''); } catch { body = null; }
      return body && body.id === Number(id) && typeof body.body === 'string' ? [200, {id: body.id, body: body.body}] : [404, {error: 'Mail not found.'}];
    }
    const installed = await read(pilot.workloadNamespace, pod, MAIL_INSTALLED_QUERY, 64, database);
    if (installed === 'f') return [200, {installed: false, total: 0, mails: [], limit: MAIL_LIST_LIMIT}];
    if (installed !== 't') return [502, {error: 'Could not read the Staging mail queue.'}];
    const list = parseMailList(await read(pilot.workloadNamespace, pod, mailListQuery(), 524288, database) ?? '');
    return list ? [200, {...list, limit: MAIL_LIST_LIMIT}] : [502, {error: 'Could not read the Staging mail queue.'}];
  };
}
