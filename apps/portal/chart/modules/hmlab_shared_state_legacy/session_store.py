"""PostgreSQL storage using the native Odoo 18/19 session rotation implementation."""
import json
import os
from contextlib import contextmanager

import psycopg2
from odoo import http


class PostgresSessionStore(http.FilesystemSessionStore):
    @contextmanager
    def cursor(self):
        connection = psycopg2.connect(os.environ['HMLAB_SESSION_DSN'], connect_timeout=3)
        try:
            with connection, connection.cursor() as cursor:
                yield cursor
        finally:
            connection.close()

    def get(self, sid):
        if not self.is_valid_key(sid):
            return self.new()
        with self.cursor() as cursor:
            # Expired sessions are refused on read, not only by vacuum, as in the newer copy (security audit run 9).
            cursor.execute('SELECT payload FROM hmlab_http_session WHERE sid = %s'
                           ' AND updated_at > now() - make_interval(secs => %s)', (sid, http.SESSION_LIFETIME))
            row = cursor.fetchone()
        return self.session_class(row[0], sid, new=False) if row else self.new()

    def save(self, session):
        with self.cursor() as cursor:
            cursor.execute('''INSERT INTO hmlab_http_session (sid, payload) VALUES (%s, %s::jsonb)
                ON CONFLICT (sid) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()''',
                (session.sid, json.dumps(dict(session))))

    def delete(self, session):
        with self.cursor() as cursor:
            cursor.execute('DELETE FROM hmlab_http_session WHERE sid = %s', (session.sid,))

    def rotate(self, session, env, *args, **kwargs):
        with self.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))', (session.sid,))
            return super().rotate(session, env, *args, **kwargs)

    def vacuum(self, max_lifetime=http.SESSION_LIFETIME):
        with self.cursor() as cursor:
            cursor.execute('DELETE FROM hmlab_http_session WHERE updated_at < now() - make_interval(secs => %s)',
                           (max_lifetime,))

    def get_missing_session_identifiers(self, identifiers):
        identifiers = set(identifiers)
        with self.cursor() as cursor:
            cursor.execute('SELECT DISTINCT left(sid, 42) FROM hmlab_http_session WHERE left(sid, 42) = ANY(%s)',
                           (list(identifiers),))
            return identifiers.difference(row[0] for row in cursor)

    def delete_from_identifiers(self, identifiers):
        if any(not http._session_identifier_re.fullmatch(value) for value in identifiers):
            raise ValueError('Invalid session identifier')
        with self.cursor() as cursor:
            cursor.execute('DELETE FROM hmlab_http_session WHERE left(sid, 42) = ANY(%s)', (list(identifiers),))


if os.environ.get('HMLAB_SESSION_DSN'):
    http.FilesystemSessionStore = PostgresSessionStore
    # A worker may have initialized its store while loading other server-wide modules.
    http.root.__dict__.pop('session_store', None)
