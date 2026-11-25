# -*- coding: utf-8 -*-
from odoo import api, models


class HmlabAttachment(models.Model):
    _inherit = "ir.attachment"

    @api.model
    def _hmlab_move_to_database(self):
        """Moves every file-stored attachment into PostgreSQL and returns how many moved.

        Odoo 10's force_storage() and search() skip attachments that belong to a binary field
        (res_field set, for example country flags and partner images), so search for them explicitly.
        """
        self.env["ir.config_parameter"].sudo().set_param("ir_attachment.location", "db")
        records = self.sudo().with_context(active_test=False).search(
            ["|", ("res_field", "=", False), ("res_field", "!=", False), ("store_fname", "!=", False)])
        for record in records:
            record.write({"datas": record.datas})
        self.env.cr.execute("SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL")
        left = self.env.cr.fetchone()[0]
        if left:
            raise ValueError("%d attachments are still stored as files" % left)
        return len(records)
