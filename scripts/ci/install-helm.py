#!/usr/bin/env python3
"""Install the checksum-locked Helm from the installer's tool lock into $RUNNER_TEMP (CI only)."""
import hashlib, io, json, os, tarfile, time, urllib.error, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
lock = json.loads((ROOT / 'providers/digitalocean/installer/dependencies/tools.lock.json').read_text())['helm']
# Self-hosted runners sit behind a link with short outages: retry with growing pauses (~2.5 min).
for attempt in range(1, 6):
    try:
        data = urllib.request.urlopen(lock['linuxAmd64Source'], timeout=60).read()
        break
    except (urllib.error.URLError, OSError) as error:
        if attempt == 5:
            raise
        print(f'Helm download attempt {attempt} failed ({error}); retrying in {15 * attempt} s', flush=True)
        time.sleep(15 * attempt)
if hashlib.sha256(data).hexdigest() != lock['linuxAmd64ArchiveSHA256']:
    raise SystemExit('Helm archive checksum mismatch')
target = Path(os.environ['RUNNER_TEMP']) / 'helm-locked'
target.mkdir(exist_ok=True)
with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
    member = archive.getmember('linux-amd64/helm')
    if not member.isfile():
        raise SystemExit('Unexpected Helm archive layout')
    (target / 'helm').write_bytes(archive.extractfile(member).read())
(target / 'helm').chmod(0o755)
with open(os.environ['GITHUB_PATH'], 'a') as stream:
    stream.write(str(target) + '\n')
print('Installed Helm', lock['version'])
