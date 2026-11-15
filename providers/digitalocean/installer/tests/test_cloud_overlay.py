import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('cloud_overlay_checks',ROOT/'scripts/cloud_overlay.py')
overlay=importlib.util.module_from_spec(spec);spec.loader.exec_module(overlay)


class OverlayTests(unittest.TestCase):
    def test_provenance_checked_packaging_is_closed_and_self_contained(self):
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)/'chart';report=overlay.render(out)
            self.assertFalse(report['cloudLifecycleEnabled']);self.assertFalse(report['productionTransportEnabled'])
            builder=(out/'app/project-workload.lab.mjs').read_text()
            self.assertIn('neutralize_database',builder)
            self.assertNotIn('nodeSelector',builder)
            self.assertNotIn('volumeName',builder)
            self.assertEqual((out/'app/projects.html').read_bytes(),(ROOT/'vendor/hmlab/chart/app/projects.html').read_bytes())
            self.assertEqual((out/'terminal/xterm.js.gz').read_bytes(),(ROOT/'vendor/hmlab/chart/terminal/xterm.js.gz').read_bytes())
            for name in overlay.RUNTIME:
                self.assertNotIn('../vendor/',(out/'app'/name).read_text())
                self.assertIn('app/'+name,(out/'templates/setup.yaml').read_text())
            self.assertIn('previewJob',(out/'app/builds.mjs').read_text())
            with self.assertRaises(ValueError):overlay.render(out)

    def test_tampered_upstream_is_rejected_before_any_overlay_output(self):
        with tempfile.TemporaryDirectory() as temp:
            source=Path(temp)/'source';shutil.copytree(ROOT/'vendor/hmlab',source)
            p=source/'chart/app/project-workload.mjs';p.write_text(p.read_text()+'\n//changed\n')
            out=Path(temp)/'chart'
            with self.assertRaisesRegex(ValueError,'provenance mismatch'):overlay.render(out,source)
            self.assertFalse(out.exists())

    def test_overlay_anchors_cannot_silently_apply_twice_or_to_different_source(self):
        self.assertEqual(overlay.replace_once('one anchor','anchor','two'),'one two')
        for text in ['missing','anchor anchor']:
            with self.assertRaises(ValueError):overlay.replace_once(text,'anchor','two')

    def test_reviewed_envoy_helper_is_pinned_and_packaged_without_changing_frozen_source(self):
        import hashlib
        with tempfile.TemporaryDirectory() as temp:
            out=Path(temp)/'chart';report=overlay.render(out)
            source=ROOT/'overlays/envoy/project-envoy.mjs'
            self.assertEqual((out/'app/project-envoy.mjs').read_bytes(),source.read_bytes())
            self.assertEqual(report['proxyMode'],'envoy-only')
            self.assertEqual(report['envoyUpstream']['files']['chart/app/project-envoy.mjs'],hashlib.sha256(source.read_bytes()).hexdigest())
            self.assertIn('project-envoy.mjs',(out/'templates/setup.yaml').read_text())
            self.assertIn('NotIn',(out/'templates/project-proxy-policy.yaml').read_text())
