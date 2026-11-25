# -*- coding: utf-8 -*-
import base64
import hashlib

from odoo import api, models


class HmlabAttachment(models.Model):
    _inherit = "ir.attachment"

    @api.model
    def _hmlab_move_to_database(self):
        """Moves every file-stored attachment into PostgreSQL and returns how many moved.

        Odoo 10's force_storage() and search() skip attachments that belong to a binary field
        (res_field set, for example country flags and partner images), so search for them explicitly.
        Odoo 10 reads a missing file as empty data, so each file's SHA-1 (its checksum, or the
        content-addressed file name) is verified before it is written to the database.
        """
        self.env["ir.config_parameter"].sudo().set_param("ir_attachment.location", "db")
        records = self.sudo().with_context(active_test=False).search(
            ["|", ("res_field", "=", False), ("res_field", "!=", False), ("store_fname", "!=", False)])
        for record in records:
            expected = record.checksum or record.store_fname.split("/")[-1]
            datas = record.datas or ""
            if hashlib.sha1(base64.b64decode(datas)).hexdigest() != expected:
                raise ValueError("Attachment %d is missing or differs from its filestore checksum" % record.id)
            record.write({"datas": datas})
        self.env.cr.execute("SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL")
        left = self.env.cr.fetchone()[0]
        if left:
            raise ValueError("%d attachments are still stored as files" % left)
        return len(records)
