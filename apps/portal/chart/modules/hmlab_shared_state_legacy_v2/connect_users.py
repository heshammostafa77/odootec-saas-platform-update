import os
import time

from odoo import models
from odoo.exceptions import AccessDenied
from odoo.http import request
from .ticket import validate_ticket


class HmlabConnectUsers(models.Model):
    _inherit = "res.users"
    _hmlab_connect_version = 2

    def _check_credentials(self, credential, user_agent_env):
        if credential.get("type") != "hmlab_connect_ticket":
            return super()._check_credentials(credential, user_agent_env)
        # This credential is valid only inside our POST controller, never RPC/password login.
        if (not request or request.httprequest.path != "/hmlab/connect"
            or request.httprequest.method != "POST"
            or not os.environ.get("HMLAB_CONNECT_ORIGIN")
            or request.httprequest.headers.get("Origin") != os.environ["HMLAB_CONNECT_ORIGIN"]
            or not (user_agent_env or {}).get("interactive")
            or not self.active or self.id != self.env.ref("base.user_admin").id):
            raise AccessDenied()
        now = int(time.time())
        try:
            claims = validate_ticket(credential.get("ticket"), os.environ.get("HMLAB_CONNECT_KEY"),
                os.environ.get("HMLAB_CONNECT_HOST"), self.env.cr.dbname, now)
        except ValueError:
            raise AccessDenied() from None
        # Consume on the authentication cursor. Odoo 18 authenticates on a separate cursor;
        # doing this only in the HTTP controller would permit cross-worker replay/races.
        self.env.cr.execute("DELETE FROM hmlab_connect_ticket WHERE expires < %s", (now,))
        self.env.cr.execute("INSERT INTO hmlab_connect_ticket (nonce, expires) VALUES (%s, %s) ON CONFLICT DO NOTHING RETURNING nonce",
            (claims["nonce"], claims["exp"]))
        if not self.env.cr.fetchone():
            raise AccessDenied()
        return {"uid": self.id, "auth_method": "hmlab_connect", "mfa": "default"}
