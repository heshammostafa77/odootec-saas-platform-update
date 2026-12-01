"""deps-publisher.py treats the pip result as hostile data (docs/PYTHON-REQUIREMENTS.md)."""
import gzip
import importlib.util
import io
import os
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('publisher', Path(__file__).parents[1] / 'chart/app/deps-publisher.py')
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class Layer(unittest.TestCase):
    def build(self, make):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / 'user'
            site = root / 'lib' / 'python3.12' / 'site-packages'
            site.mkdir(parents=True)
            make(root, site)
            out = Path(temporary) / 'layer.tar.gz'
            result = publisher.build_layer(str(root), str(out))
            data = out.read_bytes()
        with tarfile.open(fileobj=io.BytesIO(gzip.decompress(data))) as tar:
            members = {m.name: m for m in tar.getmembers()}
        return result, members, data

    def test_layout_ownership_and_modes(self):
        def make(root, site):
            (site / 'pkg').mkdir()
            (site / 'pkg' / '__init__.py').write_text('x = 1\n')
            info = site / 'pkg-1.0.dist-info'
            info.mkdir()
            (info / 'METADATA').write_text('Metadata-Version: 2.1\nName: pkg\nVersion: 1.0\n\nbody\n')
            tool = root / 'bin' / 'tool'
            tool.parent.mkdir()
            tool.write_text('#!/usr/bin/python3\n')
            os.chmod(tool, 0o4755)
        (diff_id, digest, size, packages), members, data = self.build(make)
        self.assertEqual(packages, ['pkg 1.0'])
        self.assertEqual(digest, publisher.sha(data))
        self.assertEqual(diff_id, publisher.sha(gzip.decompress(data)))
        self.assertIn('usr/local/lib/python3.12/dist-packages/pkg/__init__.py', members)
        tool = members['usr/local/bin/tool']
        self.assertEqual(tool.mode, 0o755, 'set-id bits are dropped')
        self.assertTrue(all(m.uid == 0 and m.gid == 0 and m.mtime == 0 for m in members.values()))

    def test_links_outside_the_package_tree_are_refused(self):
        def make(root, site):
            (site / 'escape').symlink_to('/etc/passwd')
        with self.assertRaisesRegex(publisher.Refused, 'link outside'):
            self.build(make)

    def test_relative_links_inside_are_kept(self):
        def make(root, site):
            (site / 'a.py').write_text('')
            (site / 'b.py').symlink_to('a.py')
        _, members, _ = self.build(make)
        self.assertTrue(members['usr/local/lib/python3.12/dist-packages/b.py'].issym())

    def test_nothing_installed(self):
        with tempfile.TemporaryDirectory() as temporary:
            with self.assertRaisesRegex(publisher.Refused, 'no packages'):
                publisher.build_layer(os.path.join(temporary, 'missing'), os.path.join(temporary, 'out'))

    def test_size_cap(self):
        def make(root, site):
            (site / 'big.bin').write_bytes(b'0' * 2048)
        saved = publisher.MAX_BYTES
        publisher.MAX_BYTES = 1024
        try:
            with self.assertRaisesRegex(publisher.Refused, 'larger than'):
                self.build(make)
        finally:
            publisher.MAX_BYTES = saved


class Locations(unittest.TestCase):
    def test_upload_locations_use_the_internal_registry_url(self):
        registry = publisher.Registry('http://registry.svc', 'registry.test', 'u', 'p')
        self.assertEqual(registry.absolute('https://registry.test/v2/project-deps/x/blobs/uploads/abc?_state=s'),
                         'http://registry.svc/v2/project-deps/x/blobs/uploads/abc?_state=s')


if __name__ == '__main__':
    unittest.main()
