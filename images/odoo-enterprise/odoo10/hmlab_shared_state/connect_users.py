# -*- coding: utf-8 -*-
import os
import time

from odoo import api, models
from odoo.exceptions import AccessDenied
from odoo.http import request

from .connect import TICKET_PREFIX
from .ticket import ticket_user, validate_ticket


def _connect_request():
    """True only inside the portal's Connect POST from the configured origin."""
    origin = os.environ.get("HMLAB_CONNECT_ORIGIN")
    try:
        http_request = request.httprequest
        return (bool(origin) and http_request.path == "/hmlab/connect" and http_request.method == "POST"
                and http_request.headers.get("Origin") == origin)
    except (AttributeError, RuntimeError):
        return False


# Odoo's own service records are never a Connect as target (internal and portal users are).
# In Odoo 10 base.user_root (id 1) is the administrator. The sign-up template user matches the newer copy's
# base.template_portal_user (security audit run 9).
SERVICE_USERS = ("base.public_user", "base.default_user", "auth_signup.default_template_user")


def connect_allowed(env, uid, target):
    """True when a ticket naming `target` (None = administrator) may sign in as user `uid`."""
    if target is None:
        return uid == 1
    if uid != target:
        return False
    return not any(getattr(env.ref(xmlid, raise_if_not_found=False), "id", None) == uid for xmlid in SERVICE_USERS)


class HmlabConnectUsers(models.Model):
    _inherit = "res.users"
    _hmlab_connect_version = 3

    @api.model
    def check_credentials(self, password):
        if not (isinstance(password, basestring) and password.startswith(TICKET_PREFIX)):  # noqa: F821
            return super(HmlabConnectUsers, self).check_credentials(password)
        now = int(time.time())
        # A ticket is valid only inside the Connect POST controller, never for RPC or the login form.
        if not _connect_request():
            raise AccessDenied()
        try:
            claims = validate_ticket(password[len(TICKET_PREFIX):], os.environ.get("HMLAB_CONNECT_KEY"),
                                     os.environ.get("HMLAB_CONNECT_HOST"), self.env.cr.dbname, now)
        except ValueError:
            raise AccessDenied()
        # Odoo 10 checks credentials as the user being signed in (env.uid). Archived users are refused here
        # too, as in the newer copy, not only by the controller (security audit run 9).
        if not connect_allowed(self.env, self.env.uid, ticket_user(claims)) or not self.browse(self.env.uid).active:
            raise AccessDenied()
        # Consume on the authentication cursor so a ticket works once across all workers.
        self.env.cr.execute("DELETE FROM hmlab_connect_ticket WHERE expires < %s", (now,))
        self.env.cr.execute("INSERT INTO hmlab_connect_ticket (nonce, expires) VALUES (%s, %s) "
                            "ON CONFLICT DO NOTHING RETURNING nonce", (claims["nonce"], claims["exp"]))
        if not self.env.cr.fetchone():
            raise AccessDenied()
