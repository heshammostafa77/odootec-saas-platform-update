// Monitor → Storage breakdown (Odoo.sh style): how the environment's database is split, which attachment types fill
// it, and which tables are largest. Sizes and counts only, never contents, read-only from the environment's own
// PostgreSQL primary. Attachments live in PostgreSQL on this platform (ir_attachment.db_datas), so the "filestore" is a
// part of the database, not a separate disk.
import { psqlRead } from './tenant-users.mjs';

export const TOP_TABLES = 6;
const CACHE_SECONDS = 300;

// One line of JSON (psqlRead keeps psql's last line). Attachment types use the recorded file_size (no detoasting).
export function storageQuery() {
  const user = "n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'";
  const attachment = "to_regclass('public.ir_attachment')";
  return "SELECT jsonb_build_object(" +
    "'database',pg_database_size(current_database())," +
    "'attachments',coalesce(pg_total_relation_size(" + attachment + "),0)," +
    "'parts',(SELECT jsonb_build_object('tables',coalesce(sum(pg_relation_size(c.oid)+pg_relation_size(c.oid,'fsm')+pg_relation_size(c.oid,'vm')),0)," +
      "'toast',coalesce(sum(CASE WHEN c.reltoastrelid<>0 THEN pg_total_relation_size(c.reltoastrelid) ELSE 0 END),0)," +
      "'indexes',coalesce(sum(pg_indexes_size(c.oid)),0)) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
      "WHERE c.relkind IN ('r','m') AND " + user + " AND c.oid IS DISTINCT FROM " + attachment + ")," +
    "'tables',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',t.relname,'bytes',t.bytes) ORDER BY t.bytes DESC),'[]'::jsonb) FROM (" +
      "SELECT c.relname,pg_total_relation_size(c.oid) AS bytes FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
      "WHERE c.relkind IN ('r','m') AND " + user + " ORDER BY 2 DESC LIMIT " + (TOP_TABLES + 1) + ") t)," +
    "'tablesTotal',(SELECT coalesce(sum(pg_total_relation_size(c.oid)),0) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
      "WHERE c.relkind IN ('r','m') AND " + user + ")," +
    "'files',CASE WHEN " + attachment + " IS NULL THEN '[]'::jsonb ELSE (SELECT coalesce(jsonb_agg(jsonb_build_object('type',f.kind,'bytes',f.bytes,'count',f.count)),'[]'::jsonb) FROM (" +
      "SELECT CASE WHEN mimetype LIKE 'image/%' THEN 'Images' WHEN mimetype='application/pdf' THEN 'PDF' " +
      "WHEN mimetype ~ '(msword|officedocument|opendocument|ms-excel|ms-powerpoint|spreadsheet|csv)' THEN 'Office documents' " +
      "WHEN mimetype LIKE 'text/%' OR mimetype IN ('application/javascript','application/json','application/xml') THEN 'Text and code' " +
      "ELSE 'Other' END AS kind,coalesce(sum(file_size),0) AS bytes,count(*) AS count FROM ir_attachment WHERE type='binary' GROUP BY 1) f) END" +
    ")::text";
}

const size = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
export function parseStorage(line) {
  let data;
  try { data = JSON.parse(line); } catch { return null; }
  if (!data || typeof data !== 'object' || !Number.isSafeInteger(data.database)) return null;
  const parts = { attachments: size(data.attachments), tables: size(data.parts?.tables), toast: size(data.parts?.toast), indexes: size(data.parts?.indexes) };
  const known = parts.attachments + parts.tables + parts.toast + parts.indexes;
  const list = (Array.isArray(data.tables) ? data.tables : []).filter(t => typeof t?.name === 'string')
    .map(t => ({ name: t.name.slice(0, 63), bytes: size(t.bytes) }));
  const top = list.slice(0, TOP_TABLES);
  const otherTables = Math.max(0, size(data.tablesTotal) - top.reduce((sum, t) => sum + t.bytes, 0));
  return {
    database: data.database,
    breakdown: [
      { name: 'Attachments', bytes: parts.attachments }, { name: 'Tables', bytes: parts.tables },
      { name: 'Indexes', bytes: parts.indexes }, { name: 'TOAST', bytes: parts.toast },
      { name: 'System and free space', bytes: Math.max(0, data.database - known) }],
    files: (Array.isArray(data.files) ? data.files : []).filter(f => typeof f?.type === 'string')
      .map(f => ({ name: f.type.slice(0, 40), bytes: size(f.bytes), count: size(f.count) })).sort((a, b) => b.bytes - a.bytes),
    tables: [...top, ...(otherTables > 0 ? [{ name: 'Other tables', bytes: otherTables }] : [])]
  };
}

// environment: {namespace, cluster} → the breakdown, cached for five minutes (Monitor refreshes every 30 seconds).
export function storageBreakdown({ kubernetes, read = psqlRead, now = () => Date.now() }) {
  const cache = new Map();
  return async ({ namespace, cluster }) => {
    const key = namespace + '/' + cluster, hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_SECONDS * 1000) return hit.value;
    const result = await kubernetes('/apis/postgresql.cnpg.io/v1/namespaces/' + namespace + '/clusters/' + cluster);
    const pod = result.status === 200 && result.data?.status?.currentPrimary;
    if (!pod || !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(pod)) return null;
    const value = parseStorage(await read(namespace, pod, storageQuery(), 65536) ?? '');
    if (value) cache.set(key, { at: now(), value: { ...value, measuredAt: new Date(now()).toISOString() } });
    return value && cache.get(key).value;
  };
}
