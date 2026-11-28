# -*- coding: utf-8 -*-
"""HTTP sessions in PostgreSQL for Odoo 10 (werkzeug session store on odoo.http.root)."""
import json
import os
import random

import psycopg2
from odoo import http
from odoo.tools import config
from odoo.tools.func import lazy_property

SESSION_LIFETIME = 60 * 60 * 24 * 7


class PostgresSessionStore(http.werkzeug.contrib.sessions.FilesystemSessionStore):
    def _connect(self):
        # psycopg2 2.5 (this image) refuses keyword arguments next to a DSN; libpq reads the URI's.
        dsn = os.environ["HMLAB_SESSION_DSN"]
        return psycopg2.connect(dsn + ("&" if "?" in dsn else "?") + "connect_timeout=3")

    def _run(self, query, params, fetch=False):
        connection = self._connect()
        try:
            with connection:
                with connection.cursor() as cursor:
                    cursor.execute(query, params)
                    return cursor.fetchone() if fetch else None
        finally:
            connection.close()

    def get(self, sid):
        if not self.is_valid_key(sid):
            return self.new()
        # Expired sessions are refused on read, not only by the occasional vacuum (security audit run 9).
        row = self._run("SELECT payload FROM hmlab_http_session WHERE sid = %s"
                        " AND updated_at > now() - make_interval(secs => %s)", (sid, SESSION_LIFETIME), fetch=True)
        if not row:
            return self.new()
        payload = row[0]
        # JSON returns unicode; Odoo 10 compares session_token (a hex str) with hmac.compare_digest,
        # which refuses str against unicode. The file store kept the str type by pickling.
        if isinstance(payload.get("session_token"), unicode):  # noqa: F821 (Python 2)
            payload["session_token"] = payload["session_token"].encode("ascii")
        return self.session_class(payload, sid, False)

    def save(self, session):
        self._run("""INSERT INTO hmlab_http_session (sid, payload) VALUES (%s, %s::jsonb)
            ON CONFLICT (sid) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()""",
            (session.sid, json.dumps(dict(session))))
        if random.random() < 0.001:
            self.vacuum()

    def delete(self, session):
        self._run("DELETE FROM hmlab_http_session WHERE sid = %s", (session.sid,))

    def vacuum(self, max_lifetime=SESSION_LIFETIME):
        self._run("DELETE FROM hmlab_http_session WHERE updated_at < now() - make_interval(secs => %s)",
                  (max_lifetime,))

    def list(self):
        return []


def _postgres_session_store(root):
    return PostgresSessionStore(config.session_dir, session_class=http.OpenERPSession)


if os.environ.get("HMLAB_SESSION_DSN"):
    http.Root.session_store = lazy_property(_postgres_session_store)
    # The server may have created its file store while loading other server-wide modules.
    http.root.__dict__.pop("session_store", None)
