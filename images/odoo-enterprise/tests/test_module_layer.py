import gzip, io, pathlib, sys, tarfile, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import module_layer  # noqa: E402

MODULES = ROOT.parents[1] / 'apps/portal/chart/modules'


class ModuleLayerTests(unittest.TestCase):
    def test_layer_is_deterministic_and_holds_only_the_module_files(self):
        for module in (MODULES / 'hmlab_shared_state', MODULES / 'hmlab_shared_state_legacy', ROOT / 'odoo10/hmlab_shared_state'):
            first, second = module_layer.module_layer(module), module_layer.module_layer(module)
            self.assertEqual(first, second)
            self.assertEqual(gzip.decompress(first[0]), first[1])
            with tarfile.open(fileobj=io.BytesIO(first[1])) as tar:
                members = tar.getmembers()
            files = [m for m in members if m.isfile()]
            self.assertEqual({m.name.rsplit('/', 1)[1] for m in files}, {p.name for p in module.glob('*.py')})
            self.assertTrue(all(m.name.startswith(module_layer.TARGET + '/') and m.mode == 0o644 and m.uid == 0 and m.mtime == 0 for m in files))
            self.assertEqual([m.name for m in members if m.isdir()], ['opt', 'opt/hmlab', 'opt/hmlab/addons', module_layer.TARGET])

    def test_image_appends_one_layer_and_labels_the_base(self):
        manifest = {'mediaType': module_layer.MANIFESTS[0], 'config': {'digest': 'x', 'size': 1}, 'layers': [{'digest': 'a'}]}
        config = {'config': {'Labels': {'keep': '1'}}, 'rootfs': {'diff_ids': ['sha256:a']}}
        new_manifest, config_bytes, layer, module_sha = module_layer.new_image(manifest, config, MODULES / 'hmlab_shared_state', 'sha256:base')
        self.assertEqual(len(new_manifest['layers']), 2)
        self.assertIn(b'"io.hmlab.platform-module.base":"sha256:base"', config_bytes)
        self.assertIn(b'"keep":"1"', config_bytes)
        self.assertEqual(len(manifest['layers']), 1)

    def test_refuses_a_directory_that_is_not_the_module(self):
        with self.assertRaises(SystemExit):
            module_layer.module_files(ROOT / 'odoo10')


if __name__ == '__main__':
    unittest.main()
