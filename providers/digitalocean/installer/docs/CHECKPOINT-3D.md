# 3D — first offline source candidate (2026-11-10)

Candidate **0.3.0-offline.1**. All 16 implementation packages are complete for offline
development; live transport, resource creation and provider acceptance remain false.
The current HMLAB portal, servers, DNS, App and existing data are unchanged.

`release_candidate.py` packages only a clean committed source revision, deterministic
maintained portal source and dependency/image lock hashes. candidate.json records
checksums and false activation/image-preservation gates. Existing outputs are never
overwritten. Verification checks both archive bytes and unpacked package inventory;
this is integrity checking, not a signed distribution. Generated files stay ignored
or outside Git and can be rebuilt on Windows or Mac from the trusted source commit.
No private source downloads, credentials, database data or image layers are included.

CLOUD-TEST-RUNBOOK.md contains exact clean-laptop Windows/Mac setup/test/package/
schema-preview commands, external activation prerequisites, repeat-update boundaries
and recovery/maintenance rules. PORTAL-PARITY.md records feature-specific offline
coverage and blocked controls. The installer repo has no setup-laptop.sh dependency
on the old lab clone and no live apply command. Credentials are fresh references,
not imported from HMLAB. The release is not air-gapped.

Final full check: **408 tests** (125 local Python, 93 local Node, 88 frozen Node,
35 frozen Python, 13 actual overlay build, 54 compatible package Node), guard,
Helm lints and actual active read-only RBAC audit. Eight real saved-contract workload
profiles / 40 non-Secret objects also pass locked OpenAPI/CRD schemas. Local runs
only; remote Actions execution is unobserved. Candidate create/verify ran successfully from clean commit bb714f0; source and
portal archives passed checksum/package inventory verification. The final handover
commit is also packaged locally after publication; candidate.json records its
exact Git revision and checksums. Artifacts are ignored, not published to Git.

Remaining external gates: account catalogs/costs/permissions; independent licensed
Odoo image preservation and destination pulls; snapshot-worker publication/pull;
reviewed live adapters/admission/isolation/activation; real CSI/TLS/browser/network/
monitoring/S3/archive/restore/rollback/failover/partition/RTO/RPO acceptance. Rename,
failed-build Retry, recovery unlock and object-version cleanup remain blocked.
No assertion of production readiness or completion of those gates is made.

Next action: review the source candidate and choose the next offline live-adapter/
acceptance-design task. Cloud resources or large image transfers require a later
explicit decision on a concrete reviewed target/cost plan. No current Odoo data
migration is needed. Keep these boundaries when continuing on either laptop.
