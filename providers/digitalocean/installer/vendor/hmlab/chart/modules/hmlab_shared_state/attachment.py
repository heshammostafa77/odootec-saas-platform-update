from odoo import models
from odoo.http.stream import Stream


class Attachment(models.Model):
    _inherit = "ir.attachment"

    def _to_http_stream(self):
        self.ensure_one()
        # Odoo 20 assets can have a local URL and database data at the same time.
        if self.type == "binary" and self.url and not self.store_fname and self.db_datas:
            data = self.raw.content
            return Stream(
                type="data",
                data=data,
                mimetype=self.mimetype,
                download_name=self.name,
                etag=self.checksum,
                public=self.public,
                last_modified=self.write_date,
                size=len(data),
            )
        return super()._to_http_stream()
