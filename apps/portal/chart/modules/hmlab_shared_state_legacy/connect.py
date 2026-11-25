import os
import time
from odoo.exceptions import AccessDenied
from odoo.http import Controller, request, route
from odoo.release import version_info
from .connect_users import connect_allowed
from .ticket import ticket_user, validate_ticket


class HmlabConnect(Controller):
    @route("/hmlab/connect", type="http", auth="public", methods=["POST"], csrf=False, sitemap=False)
    def connect(self, ticket=""):
        if (not os.environ.get("HMLAB_CONNECT_KEY") or not os.environ.get("HMLAB_CONNECT_ORIGIN")
            or request.httprequest.headers.get("Origin") != os.environ["HMLAB_CONNECT_ORIGIN"]):
            return request.make_response("Connect is unavailable.", status=403)
        # The signature is checked here only to find the user; the ticket is validated again and
        # consumed in res.users._check_credentials (connect_users.py).
        try:
            claims = validate_ticket(ticket, os.environ["HMLAB_CONNECT_KEY"], os.environ.get("HMLAB_CONNECT_HOST"),
                request.env.cr.dbname, int(time.time()))
        except ValueError:
            return request.make_response("Invalid, expired or already used Connect ticket.", status=403)
        target = ticket_user(claims)
        user = (request.env["res.users"].sudo().with_context(active_test=False).browse(target).exists()
            if target else request.env.ref("base.user_admin").sudo())
        if not user or not user.active or not connect_allowed(request.env, user.id, target):
            return request.make_response("This Odoo user cannot be connected to (inactive or a service account).", status=403)
        credential = {"login": user.login, "ticket": ticket, "type": "hmlab_connect_ticket"}
        try:
            result = request.session.authenticate(request.db if version_info[0] == 18 else request.env, credential)
        except AccessDenied:
            return request.make_response("Invalid, expired or already used Connect ticket.", status=403)
        if result["uid"] != request.session.uid or result["uid"] != user.id:
            return request.make_response("This account requires additional authentication.", status=403)
        request.session.db = request.db
        request._save_session() if version_info[0] == 18 else request._save_session(request.env)
        response = request.redirect("/odoo", 303)
        response.headers["Cache-Control"] = "no-store"
        return response

    @route("/hmlab/connect/version", type="http", auth="none", methods=["GET"], csrf=False, sitemap=False)
    def connect_version(self):
        response = request.make_response('{"connect":3}', headers=[("Content-Type", "application/json"), ("Cache-Control", "no-store")])
        return response
