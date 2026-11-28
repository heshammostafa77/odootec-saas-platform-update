"""Offline checks for refresh_sources.py (temporary Git checkouts, no registry)."""
import gzip
import hashlib
import json
import pathlib
import subprocess
import sys
import tarfile
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import refresh_sources  # noqa: E402

MANIFEST = 'application/vnd.docker.distribution.manifest.v2+json'


def make_checkout(root, branch):
    root.mkdir()
    run = lambda *a: subprocess.run(['git', '-C', str(root), *a], check=True, capture_output=True)  # noqa: E731
    run('init', '-q', '-b', branch)
    (root / 'web_enterprise').mkdir()
    (root / 'web_enterprise/__manifest__.py').write_text("{'name': 'x'}\n")
    (root / '.gitignore').write_text('*.pyc\n')
    (root / 'tool.sh').write_text('#!/bin/sh\n')
    (root / 'tool.sh').chmod(0o775)
    run('add', '.')
    run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'x',
        '--date', '2026-11-25T00:00:00Z')
    return root


class RefreshSourcesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = pathlib.Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_symlinks_must_stay_inside_the_source(self):
        def link(name, target):
            member = tarfile.TarInfo(name)
            member.type, member.linkname = tarfile.SYMTYPE, target
            return member
        self.assertEqual(refresh_sources.normalize(link('a/b/c', '../d'), 'x/').linkname, '../d')
        for target in ('/etc/passwd', '../../d', 'e/../../../d'):
            with self.assertRaises(SystemExit):
                refresh_sources.normalize(link('a/b', target), 'x/')

    def test_symlinks_cannot_chain_out_of_the_source(self):
        def link(name, target):
            member = tarfile.TarInfo(name)
            member.type, member.linkname = tarfile.SYMTYPE, target
            return member
        # p/q/y -> ../../r and p/q/w -> y/../.. each pass the lexical check, but w resolves through y to the
        # parent of the tree. Either order is refused.
        for first, second in ((('p/q/y', '../../r'), ('p/q/w', 'y/../..')), (('p/q/w', 'y/../..'), ('p/q/y', '../../r'))):
            links = {}
            refresh_sources.normalize(link(*first), 'x/', links=links)
            with self.assertRaises(SystemExit):
                refresh_sources.normalize(link(*second), 'x/', links=links)
        links = {}
        for name, target in (('a/one', 'b/file'), ('a/two', 'b/other'), ('c', 'a/b')):
            refresh_sources.normalize(link(name, target), 'x/', links=links)

    def test_checkout_must_match_version_and_be_clean(self):
        checkout = make_checkout(self.dir / 'ee', '20.0')
        self.assertEqual(len(refresh_sources.check_checkout(checkout, '20.0', 'web_enterprise/__manifest__.py')), 40)
        with self.assertRaises(SystemExit):
            refresh_sources.check_checkout(checkout, '19.0', 'web_enterprise/__manifest__.py')
        (checkout / '.gitignore').write_text('changed\n')
        with self.assertRaises(SystemExit):
            refresh_sources.check_checkout(checkout, '20.0', 'web_enterprise/__manifest__.py')

    def test_layer_is_deterministic_owned_by_odoo_without_git(self):
        checkout = make_checkout(self.dir / 'ee', '20.0')
        first = refresh_sources.write_layer(checkout, 'opt/odoo/enterprise/', self.dir / 'a.tar.gz')
        second = refresh_sources.write_layer(checkout, 'opt/odoo/enterprise/', self.dir / 'b.tar.gz')
        self.assertEqual(first, second)
        raw = gzip.decompress((self.dir / 'a.tar.gz').read_bytes())
        self.assertEqual(first[2], 'sha256:' + hashlib.sha256(raw).hexdigest())
        with tarfile.open(self.dir / 'a.tar.gz') as layer:
            members = {m.name: m for m in layer.getmembers()}
        self.assertIn('opt/odoo/enterprise/.gitignore', members)
        self.assertIn('opt/odoo/enterprise/web_enterprise/__manifest__.py', members)
        self.assertFalse(any('/.git/' in name or name.endswith('/.git') for name in members))
        self.assertEqual(members['opt/odoo/enterprise/tool.sh'].mode, 0o755)
        self.assertEqual(members['opt/odoo/enterprise/.gitignore'].mode, 0o644)
        self.assertEqual((members['opt/odoo/enterprise/.gitignore'].uid, members['opt/odoo/enterprise/.gitignore'].gid),
                         (100, 101))
        self.assertEqual((members['opt'].uid, members['opt'].gid), (0, 0))

    def test_only_enterprise_and_theme_layers_change(self):
        history = [{'created_by': 'base'}, {'created_by': 'ENV x', 'empty_layer': True},
                   {'created_by': refresh_sources.TARGETS['enterprise'] + ' # buildkit'},
                   {'created_by': refresh_sources.TARGETS['themes'] + ' # buildkit'}, {'created_by': 'platform'}]
        layers = [{'mediaType': 'l', 'digest': f'sha256:{n}', 'size': n} for n in range(4)]
        manifest = {'schemaVersion': 2, 'mediaType': MANIFEST, 'config': {'digest': 'sha256:c', 'size': 1}, 'layers': layers}
        config = {'config': {'Labels': {'keep': 'yes'}}, 'history': history,
                  'rootfs': {'type': 'layers', 'diff_ids': [f'sha256:d{n}' for n in range(4)]}}
        new = {'enterprise': ('sha256:ee', 10, 'sha256:eed'), 'themes': ('sha256:th', 20, 'sha256:thd')}
        out, config_bytes = refresh_sources.replace_layers(manifest, config, new, {'io.hmlab.enterprise.commit': 'abc'}, 'test')
        result = json.loads(config_bytes)
        self.assertEqual([l['digest'] for l in out['layers']], ['sha256:0', 'sha256:ee', 'sha256:th', 'sha256:3'])
        self.assertEqual(result['rootfs']['diff_ids'], ['sha256:d0', 'sha256:eed', 'sha256:thd', 'sha256:d3'])
        self.assertEqual(result['config']['Labels'], {'keep': 'yes', 'io.hmlab.enterprise.commit': 'abc'})
        self.assertEqual(out['config']['digest'], refresh_sources.sha(config_bytes))
        self.assertEqual(manifest['layers'][1]['digest'], 'sha256:1')  # input untouched
        with self.assertRaises(SystemExit):
            refresh_sources.replace_layers(manifest, {**config, 'history': history[:2]}, new, {}, 'test')


if __name__ == '__main__':
    unittest.main()
