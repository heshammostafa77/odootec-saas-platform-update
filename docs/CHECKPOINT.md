# Current checkpoint

Date: 2026-11-08. Resume from shared GitHub main after a fast-forward pull.

## Deployed state

- Portal `platform-setup`: revision **98**, deployed in `hmlab-platform`.
- Deployed application/chart source: `2ec6594`; revision 98 additionally sets the
  portal memory request to 128Mi and limit to 512Mi, recorded in values-hmlab.yaml.
- GitHub installation ID preserved: `178586792`; registry remains revision 3.
- Existing capacity/recycling settings, 2 Staging/project and 12/platform limits,
  customer Odoo resources, PostgreSQL data and backup/rollout safeguards preserved.
- CNPG operator retains the previously applied 256Mi request / 1Gi limit.

## Completed: Staging build deduplication and timing optimization

The active pending task from the work laptop is **complete**. Do not reimplement
it from the older investigation text. See docs/PENDING-STAGING-BUILD-DEDUP.md
(completed brief) and docs/STAGING-TIMING-2026-11-08.md (measured outcome).

- A reserved but unconfigured Staging branch routes verified pushes to durable
  Staging intents, without reading an absent Deployment or creating Development
  checks. The initial intent is saved before GitHub branch creation.
- Duplicate deliveries and explicit fork enqueue share environment/branch/SHA IDs.
- Interrupted provisioning retains queued work; retries accept newer descendants
  of the reserved source and recheck the latest head. Unrelated history is refused.
- Deferred reservations do not monopolize the global build worker, and confirmed
  cleanup of a failed reservation remains possible. Configured/active deployments
  retain their normal deletion/build protections.
- Old queued Development records for newly reserved Staging are superseded before
  checks; completed historical records remain intact. Genuine Development is preserved.
- No database copy, neutralization, isolated validation, maintenance, safety backup,
  bounded upgrade, rollback or HTTP readiness gate was removed.

## Live verification

On hmlab-ee20-verify, STG-time-dedup copied PRD at commit
edf8a6f0cab60a516ef25546fa2fafe6eb4701de and reached Ready:

- Reservation to Ready **92.825 s** (~1m33), versus **146.784 s** (~2m27) previously:
  approximately 37% faster in this small-database comparison.
- Exactly one Staging build, no Development duplicate. Two duplicate signed push
  requests returned the same build ID without another pipeline.
- Database ready after 22.845 s; checks 20 s, safety backup 4 s, upgrade 12 s.
- PRD fingerprints unchanged. Staging has matching 7 contacts and 38 attachment
  payloads (12,838,807 bytes), native neutralized flag and verified HTTPS 200.
- STG-N-1 is preserved. The user authorized deletion of older test environments;
  STG-project-phases was deleted via the portal to free one slot, keeping its
  GitHub branch/repository. STG-time-dedup remains for review. Project still has two.
- Cleanup exposed reproducible portal OOMKills with ~64MB retained metadata under
  192Mi limit. After the portal-only 512Mi limit, cleanup completed in 4.13 s and
  the new pod had zero restarts during the successful timing test.
- 68 Node tests, 23 Python tests, repository guard and Helm lint passed.
  Raw evidence is ignored under artifacts/staging-dedup/.

## Previously completed and preserved

- Branch versions/status dots, rotating progress rings and phase text:
  docs/BRANCH-INDICATORS.md (previous portal revision 96).
- Staging admission checks operator/source health, telemetry freshness, database
  size, disk/memory/CPU headroom and eligible same-node storage. New environments
  have bounded resources; builds remain serialized. See docs/STAGING-CAPACITY.md.
- User-approved PV create/recycling uses immutable scrub/ownership receipts and
  only cleared /var/lib/hmlab-volumes slots on k8s-w01/k8s-w02. Eight additional
  slots were added previously; recheck live availability rather than reapply the
  historical inventory. No filesystem quotas or physical disks were added.
- Confirmed Staging deletion retains Production and the GitHub branch. No automatic
  staging expiry/deletion or staging-limit increase is enabled.

## Continuing from either laptop

Pull first, read AGENTS.md and HANDOVER.md, inspect git status and verify the live
Helm revision. Run scripts/setup-laptop.sh once per clone and scripts/check.sh
before pushing. Windows uses Git Bash and its documented Python/OpenSSH setup.
Credentials, database exports and proprietary source stay outside Git.

## Next action

No implementation task remains pending from this handover. The user can review
STG-time-dedup and repeat Staging creation within the existing limits. Ask which
feature to work on next. If further timing optimization is requested, measure
copy/readiness, source packaging, scheduling and reconciliation/startup overhead
separately; do not remove safety gates or assume all larger databases take 93 s.
