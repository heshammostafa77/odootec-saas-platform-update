# -*- coding: utf-8 -*-
import os

import werkzeug.utils
import werkzeug.wrappers

from odoo import http
from odoo.exceptions import AccessDenied
from odoo.http import request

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
        admin = request.env(user=1)["res.users"].browse(1)  # base.user_root is the Odoo 10 administrator
        if not admin.active:
            return _refuse("Connect account is inactive.")
        try:
            uid = request.session.authenticate(request.db, admin.login, TICKET_PREFIX + (ticket or ""))
        except AccessDenied:
            uid = False
        if not uid or uid != admin.id:
            request.session.logout(keep_db=True)
            return _refuse("Invalid, expired or already used Connect ticket.")
        # This Odoo 10 build keeps no password in the session, only an HMAC session_token, so the
        # spent ticket is not stored and the session stays valid like a password login.
        response = werkzeug.utils.redirect("/web", 303)
        response.headers["Cache-Control"] = "no-store"
        return response
