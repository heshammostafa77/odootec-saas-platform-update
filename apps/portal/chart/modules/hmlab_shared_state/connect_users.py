import os
import time

from odoo import models
from odoo.exceptions import AccessDenied
from odoo.http import request
from .ticket import ticket_user, validate_ticket


# Odoo's own service records are never a Connect as target (internal and portal users are).
SERVICE_USERS = ("base.user_root", "base.public_user", "base.default_user", "base.template_portal_user")


def connect_allowed(env, uid, target):
    """True when a ticket naming `target` (None = administrator) may sign in as user `uid`."""
    if target is None:
        return uid == env.ref("base.user_admin").id
    if uid != target:
        return False
    return not any(getattr(env.ref(xmlid, raise_if_not_found=False), "id", None) == uid for xmlid in SERVICE_USERS)


class HmlabConnectUsers(models.Model):
    _inherit = "res.users"
    _hmlab_connect_version = 3

    def _check_credentials(self, credential, user_agent_env):
        if credential.get("type") != "hmlab_connect_ticket":
            return super()._check_credentials(credential, user_agent_env)
        # This credential is valid only inside our POST controller, never RPC/password login.
        if (not request or request.httprequest.path != "/hmlab/connect"
            or request.httprequest.method != "POST"
            or not os.environ.get("HMLAB_CONNECT_ORIGIN")
            or request.httprequest.headers.get("Origin") != os.environ["HMLAB_CONNECT_ORIGIN"]
            or not (user_agent_env or {}).get("interactive")
            or not self.active):
            raise AccessDenied()
        now = int(time.time())
        try:
            claims = validate_ticket(credential.get("ticket"), os.environ.get("HMLAB_CONNECT_KEY"),
                os.environ.get("HMLAB_CONNECT_HOST"), self.env.cr.dbname, now)
        except ValueError:
            raise AccessDenied() from None
        if not connect_allowed(self.env, self.id, ticket_user(claims)):
            raise AccessDenied()
        # Consume on the authentication cursor. Odoo 18 authenticates on a separate cursor;
        # doing this only in the HTTP controller would permit cross-worker replay/races.
        self.env.cr.execute("DELETE FROM hmlab_connect_ticket WHERE expires < %s", (now,))
        self.env.cr.execute("INSERT INTO hmlab_connect_ticket (nonce, expires) VALUES (%s, %s) ON CONFLICT DO NOTHING RETURNING nonce",
            (claims["nonce"], claims["exp"]))
        if not self.env.cr.fetchone():
            raise AccessDenied()
        return {"uid": self.id, "auth_method": "hmlab_connect", "mfa": "default"}
