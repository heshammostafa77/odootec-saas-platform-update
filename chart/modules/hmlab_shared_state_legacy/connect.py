import os
from odoo.exceptions import AccessDenied
from odoo.http import Controller, request, route
from odoo.release import version_info


class HmlabConnect(Controller):
    @route("/hmlab/connect", type="http", auth="public", methods=["POST"], csrf=False, sitemap=False)
    def connect(self, ticket=""):
        if (not os.environ.get("HMLAB_CONNECT_KEY") or not os.environ.get("HMLAB_CONNECT_ORIGIN")
            or request.httprequest.headers.get("Origin") != os.environ["HMLAB_CONNECT_ORIGIN"]):
            return request.make_response("Connect is unavailable.", status=403)
        admin = request.env.ref("base.user_admin").sudo()
        if not admin.active:
            return request.make_response("Connect account is inactive.", status=403)
        credential = {"login": admin.login, "ticket": ticket, "type": "hmlab_connect_ticket"}
        try:
            result = request.session.authenticate(request.db if version_info[0] == 18 else request.env, credential)
        except AccessDenied:
            return request.make_response("Invalid, expired or already used Connect ticket.", status=403)
        if result["uid"] != request.session.uid:
            return request.make_response("This account requires additional authentication.", status=403)
        request.session.db = request.db
        request._save_session() if version_info[0] == 18 else request._save_session(request.env)
        response = request.redirect("/odoo", 303)
        response.headers["Cache-Control"] = "no-store"
        return response
