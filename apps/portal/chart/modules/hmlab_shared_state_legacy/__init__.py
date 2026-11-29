from . import attachment, connect, connect_users, session_store, worker_metrics

worker_metrics.install()


def configure_database_attachments(env):
    env["ir.config_parameter"].sudo().set_param("ir_attachment.location", "db")
    env.cr.execute("""
        CREATE TABLE IF NOT EXISTS hmlab_http_session (
            sid text PRIMARY KEY,
            payload jsonb NOT NULL,
            updated_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    env.cr.execute("""
        CREATE INDEX IF NOT EXISTS hmlab_http_session_identifier_idx
        ON hmlab_http_session (left(sid, 42))
    """)
    env.cr.execute("""
        CREATE TABLE IF NOT EXISTS hmlab_connect_ticket (
            nonce text PRIMARY KEY,
            expires bigint NOT NULL
        )
    """)
