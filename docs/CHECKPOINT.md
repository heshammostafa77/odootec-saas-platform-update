# Current checkpoint

Date: 2026-11-08. Resume from GitHub main after a fast-forward pull.

## Deployed state

- Portal `platform-setup`: revision **96**, deployed in `hmlab-platform`.
- Deployed chart source: `722d9af5fb01`, integrated into main with this checkpoint.
- GitHub installation ID preserved: `178586792`. Registry remains revision 3.
- CNPG operator memory: request 256Mi / limit 1Gi, CPU unchanged. Operator Ready
  with zero restarts after 41 minutes; all listed database clusters healthy.
- Existing Production and Staging Odoo deployments available. STG-2 remains
  successfully deployed; its historical failed build is retained as history.

## Newly completed: branch version/status UI

- Odoo version and colored status indicator on Production, Staging and Development
  rows. Ready/passed is green, active work is a rotating amber ring, failures red,
  and no-build/not-deployed/suspended is hollow grey. Tooltips explain statuses.
- Development success must match the current Git head. Latest passing retries
  override historical failures; a failure can explicitly note prior code is ready.
- Commit history includes a progress ring and phase text (queued, checks, backup,
  upgrade, instance startup and recovery). Terminal states stop animation.
- Browser verification confirmed aligned version/dot columns; local preview
  confirmed continuous animation for both rings. Reduced-motion is respected.
- See docs/BRANCH-INDICATORS.md. No customer build was started solely for UI testing.

## Newly completed: local slot recycling and capacity

- User explicitly approved granting the portal PersistentVolume create permission.
  This is enabled conditionally by provisioning.localVolumeRecycling.enabled.
- Recycling is enabled in `values-hmlab-capacity.yaml`, restricted in application
  logic to /var/lib/hmlab-volumes on k8s-w01 and k8s-w02.
- Successful exact scrub Job/claim/PV ownership evidence is recorded in an
  immutable ConfigMap before old storage objects are removed. Cleanup recreates
  only the verified-cleared slot without the previous claim reference. It never
  resets a recreated slot already bound to another project.
- Durable receipts permit recovery after interruption. Cleanup also handles
  completed Job pods whose Job or owner references have already disappeared.
- Added eight new empty 10Gi slots, four per worker. All eight were Available at the end of that rollout;
  recheck the current pool because subsequent staging creation has consumed slots.
  Inventory: `infra/hmlab/staging-capacity-slots-20261108.json`; this is an applied
  one-time inventory, not a request to reapply historical infra manifests.
- Slots provide up to four more database/rollback pairs, subject to capacity and
  staging limits. They share existing worker filesystems; no physical disk was
  added and PV capacities are not filesystem quotas.
- Fixed PromQL grouping in freshness filtering before the node-hostname join.
  Live admission now allows an eligible project to create Staging.

## Preserved staging controls

- Maximum 2 Staging environments per project / 12 across the platform.
  Shada already has 2; delete an unused Staging environment before adding another
  there. No staging limit increase was requested or applied.
- Operator/source health, fresh telemetry, source DB size, actual disk headroom,
  memory/CPU reservations and eligible same-node storage precede creation.
- New Staging workloads receive bounded resources and verified placement;
  existing Production/Staging resource budgets are not automatically changed.
- Builds remain serialized; checks wait for Staging database readiness.
- Confirmed Delete Staging retains Production and GitHub branches. No automatic
  expiry or background deletion of environments is enabled.
- See `docs/STAGING-CAPACITY.md` for policy, budgets and operational details.

## Verification

- 60 Node tests, 23 Python tests, indexed credential/exclusion guard and Helm lint
  passed. Tests cover interrupted recycling, active mounts/claims, failed scrub
  evidence, conflicting ownership, already-rebound slots and orphaned Job pods.
- Disposable live test used only hmlab-slot-recycle-verify resources and a newly
  created empty slot. Sentinel scrub, receipt persistence, new PV UID and return
  to Available were verified. All test claims/pods/Jobs/receipts were removed;
  the recycled directory was verified empty with worker permissions.
- Live read-only admission: hmlab-ee19-verify allowed; Shada refused at its
  configured two-Staging limit. No customer branch was created for the test.
- No existing project data was deleted or promoted into Production.

## Continuing from either laptop

- GitHub main contains implementation, slot inventory and this handover.
- First resolve/commit local changes; then switch to main and use
  `git pull --ff-only origin main`. Do not reset/overwrite local work.
- Read AGENTS.md and HANDOVER.md, inspect git status and recheck live revision.
- Run scripts/setup-laptop.sh once per clone and scripts/check.sh before pushing.
  Windows uses Git Bash and clone-local Windows OpenSSH; Python launcher is included.
- Credentials, kubeconfigs, exports and proprietary sources remain outside Git.

## Next action

**Active pending implementation task: avoid duplicate Development builds during
Staging branch creation.** Continue this task when resuming from the home laptop.
Read `docs/PENDING-STAGING-BUILD-DEDUP.md` for evidence, likely race, scope and tests.

The user's STG-N-1 test produced both a ~78-second Development record and a
~144-second Staging record for the same branch/SHA. Staging waited behind the
Development build. Investigate reserved-but-unconfigured staging webhook routing
and implement retry-safe deduplication without bypassing any safety gates.

No fix or deployment for this task has been applied. Existing STG-N-1 succeeded
and must be preserved. Recheck current Git/cluster state before implementing.
