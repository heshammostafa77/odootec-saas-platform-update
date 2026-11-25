"""Offline checks for compose.py layer builders (no registry, no Docker Hub)."""
import gzip
import hashlib
import pathlib
import sys
import tarfile
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import compose  # noqa: E402

ODOO10 = HERE / 'odoo10'


class ComposeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = pathlib.Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_files_layer_is_deterministic(self):
        entries = [('etc', None, 0o755, 0, 0), ('etc/odoo/odoo.conf', b'[options]\n', 0o644, 105, 0)]
        first = compose.files_layer(entries, self.dir / 'a.tar.gz')
        second = compose.files_layer(entries, self.dir / 'b.tar.gz')
        self.assertEqual(first, second)
        raw = gzip.decompress((self.dir / 'a.tar.gz').read_bytes())
        self.assertEqual(first[2], 'sha256:' + hashlib.sha256(raw).hexdigest())
        with tarfile.open(self.dir / 'a.tar.gz') as layer:
            conf = layer.getmember('etc/odoo/odoo.conf')
        self.assertEqual((conf.uid, conf.gid, conf.mode, conf.mtime), (105, 0, 0o644, 0))

    def test_module_layer_is_root_owned_and_read_only(self):
        entries = compose.module_entries(ODOO10 / 'hmlab_shared_state')
        names = {name for name, *_ in entries}
        self.assertIn('opt/hmlab/addons/hmlab_shared_state/__manifest__.py', names)
        self.assertFalse(any(name.endswith('.pyc') or '__pycache__' in name for name in names))
        for name, data, mode, uid, gid in entries:
            self.assertEqual((uid, gid), (0, 0))
            self.assertEqual(mode, 0o755 if data is None else 0o644)

    def test_odoo10_config(self):
        conf = (ODOO10 / 'odoo.conf').read_text()
        paths = [line.split('=', 1)[1].strip() for line in conf.splitlines() if line.startswith('addons_path')][0].split(',')
        # Odoo 10 refuses an addons path without modules, so the empty /mnt/extra-addons is not a default.
        self.assertEqual(paths, ['/opt/odoo/enterprise', '/opt/odoo/themes', '/usr/lib/python2.7/dist-packages/odoo/addons'])
        entrypoint = (ODOO10 / 'entrypoint.sh').read_text()
        self.assertIn('[ "$param" = db_password ] && [[ -v PGPASSWORD ]]', entrypoint)


if __name__ == '__main__':
    unittest.main()
