"""Barman ObjectStore paths on RustFS must not end in '/' below the bucket (offline check).

Barman's retention adds its own '/', so `s3://bucket/folder/` makes it list `folder//<server>/base/`.
RustFS answers that ListObjectsV2 with 400 InvalidArgument and old backups are never deleted
(found 2026-12-04 on demos-engine and odootec-demos). Backups and WAL keep the same object
paths with or without the slash, so the slash-free form is safe for existing archives."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[4]
PATTERN = re.compile(r'destinationPath:\s*["\']?(s3://[^\s"\']+)')


class DestinationPathTest(unittest.TestCase):
    def test_no_trailing_slash_below_the_bucket(self):
        found = []
        for path in ROOT.glob('**/*.yaml'):
            if 'node_modules' in path.parts or '.git' in path.parts:
                continue
            for url in PATTERN.findall(path.read_text(errors='ignore')):
                found.append(url)
                bucket_only = url.rstrip('/').count('/') == 2  # s3://bucket or s3://bucket/
                self.assertTrue(bucket_only or not url.endswith('/'), f'{path.relative_to(ROOT)}: {url}')
        self.assertTrue(any('demos-engine' in url for url in found), 'the demo backup stores were not scanned')


if __name__ == '__main__':
    unittest.main()
