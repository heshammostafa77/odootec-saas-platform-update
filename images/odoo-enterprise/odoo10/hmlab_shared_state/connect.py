# -*- coding: utf-8 -*-
import os
import time

import werkzeug.utils
import werkzeug.wrappers

from odoo import http
from odoo.exceptions import AccessDenied
from odoo.http import request

from .ticket import ticket_user, validate_ticket

# Marks a Connect ticket passed through Odoo 10's password-based authenticate(); see connect_users.py.
TICKET_PREFIX = "hmlab-connect-ticket:"


def _refuse(message):
    # Odoo 10's make_response() takes no status.
    return werkzeug.wrappers.Response(message, status=403, content_type="text/plain; charset=utf-8",
                                      headers={"Cache-Control": "no-store"})


class HmlabConnect(http.Controller):
    @http.route("/hmlab/connect", type="http", auth="none", methods=["POST"], csrf=False)
    def connect(self, ticket="", **kwargs):
        origin = os.environ.get("HMLAB_CONNECT_ORIGIN")
        if (not os.environ.get("HMLAB_CONNECT_KEY") or not origin
                or request.httprequest.headers.get("Origin") != origin or not request.db):
            return _refuse("Connect is unavailable.")
        # The signature is checked here only to find the user; the ticket is validated again and
        # consumed in res.users.check_credentials (connect_users.py).
        try:
            claims = validate_ticket(ticket, os.environ["HMLAB_CONNECT_KEY"], os.environ.get("HMLAB_CONNECT_HOST"),
                                     request.db, int(time.time()))
        except ValueError:
            return _refuse("Invalid, expired or already used Connect ticket.")
        from .connect_users import connect_allowed  # connect_users imports TICKET_PREFIX from here
        target = ticket_user(claims)
        users = request.env(user=1)["res.users"].with_context(active_test=False)
        user = users.browse(target or 1).exists()  # base.user_root is the Odoo 10 administrator
        if not user or not user.active or not connect_allowed(request.env(user=1), user.id, target):
            return _refuse("This Odoo user cannot be connected to (inactive or a service account).")
        try:
            uid = request.session.authenticate(request.db, user.login, TICKET_PREFIX + (ticket or ""))
        except AccessDenied:
            uid = False
        if not uid or uid != user.id:
            request.session.logout(keep_db=True)
            return _refuse("Invalid, expired or already used Connect ticket.")
        # This Odoo 10 build keeps no password in the session, only an HMAC session_token, so the
        # spent ticket is not stored and the session stays valid like a password login.
        response = werkzeug.utils.redirect("/web", 303)
        response.headers["Cache-Control"] = "no-store"
        return response

    @http.route("/hmlab/connect/version", type="http", auth="none", methods=["GET"], csrf=False)
    def connect_version(self, **kwargs):
        return werkzeug.wrappers.Response('{"connect":3}', status=200, content_type="application/json",
                                          headers={"Cache-Control": "no-store"})
