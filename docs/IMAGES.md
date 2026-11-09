# Image inventory and preservation

images/odoo-images.lock.json records the current Odoo 18/19/20 Enterprise and
20 Community digest references. It contains no image layers. Provenance comes
from committed lab settings and the image build recipe; Enterprise was validated
on Linux amd64. This metadata is not an offline backup or a destination pull test.

## Work over VPN now

Keep source, manifests, checksums, image references and tests small. Do not pull
all layers to this laptop or commit archives/proprietary source. The original lab
registry is single-node storage; portability is not achieved merely by recording
its URL. Image sizes, source-manifest architecture and copies must be verified.

`platform.py image-plan` prints argument arrays only; it never executes a copy.
Authenticate interactively through skopeo's auth store on the trusted transfer
host, not token/password flags in logs or shell history. Do not export Kubernetes
registry Secrets into this repository.

## Preferred copy path

Run registry-to-registry copy on a trusted server with source and destination
access. Commands use --all --preserve-digests and immutable source digests. The
laptop sends control traffic; image layers traverse the server's network path.
This avoids a laptop/VPN round trip but still consumes server WAN bandwidth and
may incur cloud transfer/storage charges. Check architecture and destination
support. Verify destination digests, private permissions and a real cluster pull,
then generate target-specific image references before deployment.

## Home LAN/offline path

On a Linux transfer host (or WSL2 with tools/storage), export the four images to
ignored image-exports/ or an appropriate private external drive. The generated
OCI archive commands are a starting plan; verify source/destination media-type
support. If a format conversion prevents digest preservation, stop and record
source/destination manifest digests rather than silently relaxing checks.
Archives may repeat shared layers; consider a tested multi-image layout/bundle
for deduplication. Hash every archive, retain an inventory and verify an import
and pull into an isolated destination before declaring preservation complete.
Protect any offline proprietary material appropriately and keep it out of Git.

Acceptance evidence must include source/destination digest or documented format
conversion, platform, byte size, archive SHA256, import and pull test. Export,
transfer and verification remain PENDING; no large files have moved in this task.


Solution-only recovery excludes current Odoo databases, attachments, sessions and
backup archives. See SOLUTION-RECOVERY.md for the off-lab asset inventory/audit.
No current data export is requested or performed.
