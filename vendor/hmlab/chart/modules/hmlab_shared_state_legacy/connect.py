import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import time

from odoo.http import Controller, request, route
from odoo.release import version_info


class HmlabConnect(Controller):
    @route("/hmlab/connect", type="http", auth="public", methods=["POST"], csrf=False, sitemap=False)
    def connect(self, ticket=""):
        key = os.environ.get("HMLAB_CONNECT_KEY")
        if not key or request.httprequest.headers.get("Origin") != os.environ.get("HMLAB_CONNECT_ORIGIN"):
            return request.make_response("Connect is unavailable.", status=403)

        parts = ticket.split(".")
        if len(ticket) > 2048 or len(parts) != 2 or not all(re.fullmatch(r"[A-Za-z0-9_-]+", part) for part in parts):
            return request.make_response("Invalid Connect ticket.", status=403)
        encoded, signature = parts
        mac = hmac.new(key.encode(), encoded.encode(), hashlib.sha256).digest()
        expected = base64.urlsafe_b64encode(mac).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            return request.make_response("Invalid Connect ticket.", status=403)

        try:
            claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        except (ValueError, binascii.Error):
            return request.make_response("Invalid Connect ticket.", status=403)
        now = int(time.time())
        if (
            claims.get("aud") != os.environ["HMLAB_CONNECT_HOST"]
            or claims.get("sub") != os.environ["HMLAB_CONNECT_USER"]
            or not isinstance(claims.get("exp"), int)
            or not now <= claims["exp"] <= now + 35
            or not re.fullmatch(r"[A-Za-z0-9_-]{43}", claims.get("nonce", ""))
        ):
            return request.make_response("Invalid or expired Connect ticket.", status=403)

        request.env.cr.execute("DELETE FROM hmlab_connect_ticket WHERE expires < %s", (now,))
        request.env.cr.execute(
            "INSERT INTO hmlab_connect_ticket (nonce, expires) VALUES (%s, %s) ON CONFLICT DO NOTHING RETURNING nonce",
            (claims["nonce"], claims["exp"]),
        )
        if not request.env.cr.fetchone():
            return request.make_response("Connect ticket has already been used.", status=403)

        admin = request.env.ref("base.user_admin").sudo()
        credential = {"login": admin.login, "password": os.environ["HMLAB_CONNECT_PASSWORD"], "type": "password"}
        result = request.session.authenticate(request.db if version_info[0] == 18 else request.env, credential)
        if result["uid"] != request.session.uid:
            return request.make_response("This account requires additional authentication.", status=403)
        request.session.db = request.db
        request._save_session() if version_info[0] == 18 else request._save_session(request.env)
        response = request.redirect("/odoo", 303)
        response.headers["Cache-Control"] = "no-store"
        return response
