# -*- coding: utf-8 -*-
"""Database manager off means off, as in Odoo 18 and later.

Odoo 10 checks only the master password before create, duplicate, drop, dump, restore, rename and
change_admin_password over /jsonrpc and /xmlrpc/db; --no-database-list (list_db = False) hides only the
list. The platform never sets a master password, so Odoo 10 kept its default, `admin`. While list_db is
False every master-password check now fails, whatever password is sent.

Loaded server-wide (--load=base,web,hmlab_shared_state), so the patch is in place before the first request.
"""
import logging

import odoo
from odoo.exceptions import AccessDenied
from odoo.service import db as db_service

_logger = logging.getLogger(__name__)
_odoo_check_super = db_service.check_super


def check_super(passwd):
    if not odoo.tools.config['list_db']:
        _logger.warning('Database management refused: the database manager is off')
        raise AccessDenied()
    return _odoo_check_super(passwd)


def install():
    if getattr(db_service.check_super, '_hmlab', False):
        return
    check_super._hmlab = True
    # service.db.dispatch and the web controllers look the function up on the module at call time;
    # res.users bound its own name at import.
    db_service.check_super = check_super
    try:
        from odoo.addons.base.res import res_users
        res_users.check_super = check_super
    except ImportError:
        pass


install()
