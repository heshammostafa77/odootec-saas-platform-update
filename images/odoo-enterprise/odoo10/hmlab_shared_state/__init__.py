# -*- coding: utf-8 -*-
"""Odoo 10 / Python 2.7 port of hmlab_shared_state: attachments and HTTP sessions in PostgreSQL,
and the portal's single-use Connect ticket. Same tables and ticket format as the Odoo 18-20 module.
Database management (drop, dump, restore...) stays off while list_db is False, as in Odoo 18+."""
from . import attachment, connect, connect_users, database_manager, session_store, worker_metrics

worker_metrics.install()


def configure_database_attachments(cr, registry):
    from odoo import api, SUPERUSER_ID
    env = api.Environment(cr, SUPERUSER_ID, {})
    cr.execute("""
        CREATE TABLE IF NOT EXISTS hmlab_http_session (
            sid text PRIMARY KEY,
            payload jsonb NOT NULL,
            updated_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    cr.execute("""
        CREATE TABLE IF NOT EXISTS hmlab_connect_ticket (
            nonce text PRIMARY KEY,
            expires bigint NOT NULL
        )
    """)
    # Attachments created before this module (installed in the same run) were written as files.
    env["ir.attachment"]._hmlab_move_to_database()
