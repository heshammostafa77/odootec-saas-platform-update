"""Offline checks for the Odoo 18 entrypoint and the layer it is published in (no registry)."""
import hashlib
import io
import json
import os
import pathlib
import subprocess
import sys
import tarfile
import gzip
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import append_layer  # noqa: E402

SECRET = 'not-a-real-password-7f3a'


def run_entrypoint(env):
    """Runs entrypoint-18.sh with stub odoo and wait-for-psql.py; returns the argv each received."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        out = tmp / 'argv'
        out.mkdir()
        for name in ('odoo', 'wait-for-psql.py'):
            stub = tmp / name
            stub.write_text('#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done > "$STUB_OUT/' + name + '"\n')
            stub.chmod(0o755)
        (tmp / 'odoo.conf').write_text('[options]\naddons_path = /mnt/extra-addons\n')
        clean = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
        subprocess.run(['bash', str(HERE / 'entrypoint-18.sh'), 'odoo', '-d', 'odoo'], check=True,
                       env={**clean, 'PATH': str(tmp) + ':' + clean['PATH'], 'ODOO_RC': str(tmp / 'odoo.conf'),
                            'STUB_OUT': str(out), 'HOST': 'db-rw', 'USER': 'odoo', 'PASSWORD': SECRET, **env})
        return {name: (out / name).read_text().split('\n')[:-1] for name in ('odoo', 'wait-for-psql.py')}


class EntrypointTest(unittest.TestCase):
    def test_password_stays_off_the_command_line_with_pgpassword(self):
        for name, argv in run_entrypoint({'PGPASSWORD': SECRET}).items():
            self.assertNotIn('--db_password', argv, name)
            self.assertNotIn(SECRET, argv, name)
            # Odoo 18 does not read PGHOST/PGUSER, so host, port and user are still arguments.
            for flag, value in (('--db_host', 'db-rw'), ('--db_port', '5432'), ('--db_user', 'odoo')):
                self.assertEqual(argv[argv.index(flag) + 1], value, name)
        self.assertEqual(run_entrypoint({'PGPASSWORD': SECRET})['odoo'][:2], ['-d', 'odoo'])

    def test_without_pgpassword_it_behaves_like_upstream(self):
        argv = run_entrypoint({})['odoo']
        self.assertEqual(argv[argv.index('--db_password') + 1], SECRET)

    def test_only_the_pgpassword_check_differs_from_upstream_18(self):
        script = (HERE / 'entrypoint-18.sh').read_text()
        self.assertEqual(script.count('[[ -v PGPASSWORD ]]'), 1)
        self.assertIn('check_config "db_password" "$PASSWORD"', script)
        self.assertTrue(os.access(HERE / 'entrypoint-18.sh', os.X_OK))


class LayerTest(unittest.TestCase):
    manifest = {'schemaVersion': 2, 'mediaType': append_layer.MANIFESTS[0],
                'config': {'mediaType': 'application/vnd.docker.container.image.v1+json', 'digest': 'sha256:' + '0' * 64, 'size': 1},
                'layers': [{'mediaType': append_layer.LAYER_TYPES[append_layer.MANIFESTS[0]], 'digest': 'sha256:' + '1' * 64, 'size': 2}]}
    config = {'config': {'Entrypoint': ['/entrypoint.sh'], 'Cmd': ['odoo'], 'User': 'odoo', 'Labels': {'a': 'b'}},
              'rootfs': {'type': 'layers', 'diff_ids': ['sha256:' + '2' * 64]}, 'history': []}

    def test_one_deterministic_layer_with_only_entrypoint(self):
        script = (HERE / 'entrypoint-18.sh').read_bytes()
        manifest, config_bytes, layer = append_layer.new_image(self.manifest, self.config, script, {'x': 'y'})
        again = append_layer.new_image(self.manifest, self.config, script, {'x': 'y'})
        self.assertEqual((manifest, config_bytes, layer), again)
        self.assertEqual(manifest['layers'][:-1], self.manifest['layers'])
        self.assertEqual(manifest['layers'][-1]['digest'], 'sha256:' + hashlib.sha256(layer).hexdigest())
        config = json.loads(config_bytes)
        tar = gzip.decompress(layer)
        self.assertEqual(config['rootfs']['diff_ids'], self.config['rootfs']['diff_ids'] + ['sha256:' + hashlib.sha256(tar).hexdigest()])
        self.assertEqual(manifest['config']['digest'], 'sha256:' + hashlib.sha256(config_bytes).hexdigest())
        self.assertEqual(config['config']['Labels'], {'a': 'b', 'x': 'y'})
        self.assertEqual(config['config']['User'], 'odoo')
        with tarfile.open(fileobj=io.BytesIO(tar)) as archive:
            (member,) = archive.getmembers()
            self.assertEqual((member.name, member.mode, member.uid, member.gid), ('entrypoint.sh', 0o755, 0, 0))
            self.assertEqual(archive.extractfile(member).read(), script)

    def test_refuses_unexpected_bases(self):
        with self.assertRaises(ValueError):
            append_layer.new_image({**self.manifest, 'mediaType': 'application/vnd.oci.image.index.v1+json'}, self.config, b'', {})
        other = json.loads(json.dumps(self.config))
        other['config']['Entrypoint'] = ['/bin/sh']
        with self.assertRaises(ValueError):
            append_layer.new_image(self.manifest, other, b'', {})


if __name__ == '__main__':
    unittest.main()
