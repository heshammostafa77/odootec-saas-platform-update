import importlib.util,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
s=importlib.util.spec_from_file_location('candidate_tests',ROOT/'scripts/release_candidate.py');M=importlib.util.module_from_spec(s);s.loader.exec_module(M)
class CandidateTests(unittest.TestCase):
 def candidate(self,root):
  P=M.load('portal_package');P.package(root/'portal');P.archive(root/'portal',root/'portal-source.tgz');(root/'solution-source.tar').write_bytes(b'synthetic-source-fixture')
  m={'schemaVersion':1,'candidateVersion':M.VERSION,'sourceRevision':'a'*40,'upstreamRevision':'b'*40,'files':{n:M.sha(root/n) for n in ['portal-source.tgz','solution-source.tar','portal/portal-package.json']},'locks':{},**M.GATES}
  (root/'candidate.json').write_text(json.dumps(m));return m
 def test_dirty_source_or_invalid_revision_cannot_be_packaged(self):
  for values in [[' M runtime/example\n'],['','not-a-revision']]:
   with patch.object(M.subprocess,'check_output',side_effect=values):
    with self.assertRaises(ValueError):M.source_revision()
 def test_changed_artifact_and_changed_package_file_are_refused(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);self.candidate(root);self.assertFalse(M.verify(root)['providerAcceptance']);(root/'portal/chart/app/projects.html').write_text('modified')
   with self.assertRaises(ValueError):M.verify(root)
   (root/'solution-source.tar').write_bytes(b'changed')
   with self.assertRaises(ValueError):M.verify(root)
 def test_live_claim_and_arbitrary_manifest_path_are_refused(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);m=self.candidate(root)
   for update in [{'productionTransportEnabled':True},{'independentOdooImagesVerified':True},{'files':{'../outside':'a'*64}}]:
    (root/'candidate.json').write_text(json.dumps({**m,**update}))
    with self.assertRaises(ValueError):M.verify(root)
