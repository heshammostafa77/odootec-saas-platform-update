"""Offline checks for the scoped RustFS key map and policies (no cluster, no RustFS)."""
import pathlib
import sys
import types
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import scoped_keys  # noqa: E402


class ScopedKeysTest(unittest.TestCase):
    def test_every_namespace_has_its_own_user_and_no_overlap_with_platform_data(self):
        users = [user for user, _ in scoped_keys.SCOPES.values()]
        self.assertEqual(len(users), len(set(users)))
        for namespace, (_, prefixes) in scoped_keys.SCOPES.items():
            self.assertTrue(prefixes and all(p.endswith('/') and p.strip('/') for p in prefixes), namespace)
            if namespace != 'kube-system':
                self.assertNotIn('hmlab-etcd/', prefixes, 'only the etcd job reaches the etcd snapshots')
            if namespace not in ('hmlab-platform',):
                self.assertNotIn('platform-db/', prefixes, namespace)

    def test_shared_saas_servers_get_their_own_secret_and_only_their_prefix(self):
        self.assertEqual(scoped_keys.target('hmlab-projects'), ('hmlab-projects', 'hmlab-rustfs'))
        self.assertEqual(scoped_keys.target('hmlab-projects/saas-shared-db-rustfs'), ('hmlab-projects', 'saas-shared-db-rustfs'))
        self.assertEqual(scoped_keys.SCOPES['hmlab-projects/saas-shared-db-rustfs'], ('hmlab-saas-shared-db', ['saas-shared-db/']))
        self.assertNotIn('saas-shared-db/', scoped_keys.SCOPES['hmlab-projects'][1])

    def test_policy_only_names_its_prefixes_and_no_admin_or_bucket_config_actions(self):
        statements = scoped_keys.policy(['a/', 'b/'])['Statement']
        actions = {action for statement in statements for action in statement['Action']}
        self.assertFalse({a for a in actions if a == 's3:*' or 'Bucket' in a and a not in
                          ('s3:ListBucket', 's3:ListBucketMultipartUploads', 's3:GetBucketLocation')})
        self.assertFalse({a for a in actions if 'Retention' in a or 'Lock' in a or 'Versioning' in a or 'Lifecycle' in a or 'Policy' in a})
        objects = [s for s in statements if 's3:GetObject' in s['Action']][0]['Resource']
        self.assertEqual(objects, ['arn:aws:s3:::hmlab-postgres/a/*', 'arn:aws:s3:::hmlab-postgres/b/*'])
        listing = [s for s in statements if 's3:ListBucket' in s['Action']][0]
        self.assertEqual(listing['Resource'], ['arn:aws:s3:::hmlab-postgres'])  # bucket-wide listing (HeadBucket)
        self.assertNotIn('Condition', listing)

    def test_checks_probe_another_prefix_and_the_admin_api(self):
        labels = [(label, allowed) for label, *_, allowed in scoped_keys.checks(['demos-engine/'])]
        self.assertIn(('list own prefix', True), labels)
        self.assertIn(('admin API', False), labels)
        self.assertIn(('head bucket', True), labels)
        self.assertIn(('read hmlab-etcd/', False), labels)
        self.assertIn(('delete hmlab-etcd/', False), labels)
        self.assertIn(('write platform-db/', False), [(l, a) for l, *_, a in scoped_keys.checks(['hmlab-etcd/'])])

    def test_admin_key_comes_only_from_the_environment_and_never_touches_a_secret(self):
        touched = []
        original = (scoped_keys.kubectl, scoped_keys.S3.call, scoped_keys.ssl.create_default_context)
        scoped_keys.kubectl = lambda *args, **kwargs: touched.append(args) or '{}'
        scoped_keys.ssl.create_default_context = lambda **kwargs: types.SimpleNamespace(check_hostname=True)
        try:
            with self.assertRaises(SystemExit) as missing:
                scoped_keys.admin_client(environ={}, ca_pem='ca')
            self.assertIn('password manager', str(missing.exception))
            with self.assertRaises(SystemExit):
                scoped_keys.admin_client(environ={'RUSTFS_ADMIN_ACCESS_KEY_ID': 'a'}, ca_pem='ca')
            scoped_keys.S3.call = lambda self, method, path, *a, **k: (200, b'') if path == '/rustfs/admin/v3/list-users' else (500, b'')
            client, ca = scoped_keys.admin_client(environ={'RUSTFS_ADMIN_ACCESS_KEY_ID': 'a', 'RUSTFS_ADMIN_SECRET_ACCESS_KEY': 'b'}, ca_pem='ca')
            self.assertEqual((client.access, ca), ('a', 'ca'))
            scoped_keys.S3.call = lambda self, *a, **k: (403, b'')
            with self.assertRaises(SystemExit):
                scoped_keys.admin_client(environ={'RUSTFS_ADMIN_ACCESS_KEY_ID': 'a', 'RUSTFS_ADMIN_SECRET_ACCESS_KEY': 'b'}, ca_pem='ca')
        finally:
            scoped_keys.kubectl, scoped_keys.S3.call, scoped_keys.ssl.create_default_context = original
        self.assertEqual(touched, [], 'admin_client must not read or write any Secret when the CA is given')
        self.assertNotIn('hmlab-rustfs-admin', pathlib.Path(scoped_keys.__file__).read_text())


class MirrorPolicyTest(unittest.TestCase):
    def test_read_only_on_the_whole_bucket(self):
        statements = scoped_keys.mirror_policy()['Statement']
        actions = {a for s in statements for a in s['Action']}
        self.assertEqual(actions, {'s3:GetBucketLocation', 's3:ListBucket', 's3:GetObject'})
        self.assertIn([f'arn:aws:s3:::{scoped_keys.BUCKET}/*'], [s['Resource'] for s in statements])


if __name__ == '__main__':
    unittest.main()
