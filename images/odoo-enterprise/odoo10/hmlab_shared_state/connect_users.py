# -*- coding: utf-8 -*-
import os
import time

from odoo import api, models
from odoo.exceptions import AccessDenied
from odoo.http import request

from .connect import TICKET_PREFIX
from .ticket import validate_ticket


def _connect_request():
    """True only inside the portal's Connect POST from the configured origin."""
    origin = os.environ.get("HMLAB_CONNECT_ORIGIN")
    try:
        http_request = request.httprequest
        return (bool(origin) and http_request.path == "/hmlab/connect" and http_request.method == "POST"
                and http_request.headers.get("Origin") == origin)
    except (AttributeError, RuntimeError):
        return False


class HmlabConnectUsers(models.Model):
    _inherit = "res.users"
    _hmlab_connect_version = 2

    @api.model
    def check_credentials(self, password):
        if not (isinstance(password, basestring) and password.startswith(TICKET_PREFIX)):  # noqa: F821
            return super(HmlabConnectUsers, self).check_credentials(password)
        now = int(time.time())
        # A ticket is valid only inside the Connect POST controller, never for RPC or the login form.
        if not _connect_request() or self.env.uid != 1:
            raise AccessDenied()
        try:
            claims = validate_ticket(password[len(TICKET_PREFIX):], os.environ.get("HMLAB_CONNECT_KEY"),
                                     os.environ.get("HMLAB_CONNECT_HOST"), self.env.cr.dbname, now)
        except ValueError:
            raise AccessDenied()
        # Consume on the authentication cursor so a ticket works once across all workers.
        self.env.cr.execute("DELETE FROM hmlab_connect_ticket WHERE expires < %s", (now,))
        self.env.cr.execute("INSERT INTO hmlab_connect_ticket (nonce, expires) VALUES (%s, %s) "
                            "ON CONFLICT DO NOTHING RETURNING nonce", (claims["nonce"], claims["exp"]))
        if not self.env.cr.fetchone():
            raise AccessDenied()
