import hashlib
import hmac
import json
import os
import time
from contextlib import contextmanager

import psycopg2
from odoo.http import session as http_session
from odoo.sql_db import SQL


class PostgresSessionStore(http_session.SessionStore):
    def __init__(self, *, path=None):
        self.session_cls = http_session.Session
        self.dsn = os.environ["HMLAB_SESSION_DSN"]

    @contextmanager
    def cursor(self):
        connection = psycopg2.connect(self.dsn, connect_timeout=3)
        try:
            with connection, connection.cursor() as cursor:
                yield cursor
        finally:
            connection.close()

    def get(self, sid, *, keep_sid=False):
        if not self.is_valid_session_id(sid):
            return self.new()
        with self.cursor() as cursor:
            # Expired sessions are refused on read, not only by vacuum (security audit run 9).
            cursor.execute("SELECT payload FROM hmlab_http_session WHERE sid = %s"
                           " AND updated_at > now() - make_interval(secs => %s)", (sid, http_session.SESSION_LIFETIME))
            row = cursor.fetchone()
        if row:
            return self.session_cls(row[0], sid, new=False)
        return self.session_cls({}, sid, new=False) if keep_sid else self.new()

    def save(self, session):
        with self.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO hmlab_http_session (sid, payload) VALUES (%s, %s::jsonb)
                ON CONFLICT (sid) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()
                """,
                (session.sid, json.dumps(dict(session))),
            )

    def delete(self, session):
        with self.cursor() as cursor:
            cursor.execute("DELETE FROM hmlab_http_session WHERE sid = %s", (session.sid,))

    def rotate(self, session, env, *, soft=False):
        with self.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (session.sid,))
            super().rotate(session, env, soft=soft)

    def vacuum(self, max_lifetime=http_session.SESSION_LIFETIME):
        with self.cursor() as cursor:
            cursor.execute(
                "DELETE FROM hmlab_http_session WHERE updated_at < now() - make_interval(secs => %s)",
                (max_lifetime,),
            )

    def get_missing_session_identifiers(self, identifiers):
        identifiers = set(identifiers)
        with self.cursor() as cursor:
            cursor.execute(
                "SELECT DISTINCT left(sid, 42) FROM hmlab_http_session WHERE left(sid, 42) = ANY(%s)",
                (list(identifiers),),
            )
            return identifiers.difference(row[0] for row in cursor)

    def delete_from_identifiers(self, identifiers):
        valid = [value for value in identifiers if http_session._session_identifier_re.fullmatch(value)]
        with self.cursor() as cursor:
            cursor.execute("DELETE FROM hmlab_http_session WHERE left(sid, 42) = ANY(%s)", (valid,))


def check_postgres_bus_sessions(cr, sessions):
    from odoo.addons.bus.session_helpers import _get_session_token_query_params

    store = http_session.session_store()
    now = time.time()
    resolved = {}
    pending = {}
    for original in sessions:
        if original.sid in resolved or original.sid in pending:
            continue
        if original.uid is None:
            resolved[original.sid] = original
            continue
        current = store.get(original.sid)
        if not current.is_new and "next_sid" in current:
            current = store.get(current["next_sid"])
        if current.is_new or current.uid is None:
            continue
        store.delete_old_sessions(current)
        if current.get("deletion_time", float("inf")) <= now:
            continue
        pending[original.sid] = current

    if not pending:
        return resolved
    params = _get_session_token_query_params(cr, {session.uid for session in pending.values()})
    cr.execute(SQL("SELECT %(select)s FROM %(from)s %(joins)s WHERE %(where)s GROUP BY %(group_by)s", **params))
    columns = [column.name for column in cr.description]
    id_index = columns.index("id")
    keys = {
        row[id_index]: str(tuple((name, value) for name, value in zip(columns, row) if value is not None)).encode()
        for row in cr.fetchall()
    }
    for original_sid, current in pending.items():
        key = keys.get(current.uid)
        if key and current.session_token:
            expected = hmac.new(key, current.sid.encode(), hashlib.sha256).hexdigest()
            if hmac.compare_digest(expected, current.session_token):
                resolved[original_sid] = current
    return resolved


if os.environ.get("HMLAB_SESSION_DSN"):
    http_session.SessionStore = PostgresSessionStore
    http_session.session_store.cache_clear()

    # This Odoo build's bus validator directly reads session files.
    from odoo.addons.bus import bus_dispatcher, session_helpers

    if hasattr(session_helpers, "_get_session_token_query_params"):
        session_helpers.check_sessions = check_postgres_bus_sessions
        bus_dispatcher.check_sessions = check_postgres_bus_sessions
