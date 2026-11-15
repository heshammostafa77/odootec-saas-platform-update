# Pending task: avoid duplicate Development builds during Staging creation

Status: **Complete — implemented, deployed and verified on 2026-11-08.**
Requested by the user on 2026-11-08 after inspecting actual build timings.
The original investigation below is retained for context. The outcome is recorded
at the end and in docs/STAGING-TIMING-2026-11-08.md; this task is no longer pending.

## Objective

Creating a Staging branch should run the necessary Staging pipeline once, without
also queuing a disposable Development build for that same staging branch/commit.
Keep genuine Development builds and all staging safety gates intact.

## Observed evidence

Project: `hmlab-ee20-verify`; branch: `STG-N-1`.
Commit: `edf8a6f0cab60a516ef25546fa2fafe6eb4701de`.
Both records succeeded. Their relevant UTC timestamps were read from Kubernetes:

| Record / operation | Start | Finish | Duration |
|---|---|---|---|
| Development-mode record `build-9a5d251a1d466ee84d90a1f35543ee7b` | 16:00:30.251 | 16:01:48.289 | ~78s |
| Staging record `build-4993153872f82599cbcd4b440d172e92` | 16:00:30.602 | 16:02:54.472 | ~144s, including queue time |
| Staging check Job | 16:01:58 | 16:02:21 | 23s |
| Staging safety-backup Job | 16:02:30 | 16:02:35 | 5s |
| Staging upgrade Job | 16:02:36 | 16:02:48 | 12s |

The durable build worker processes the oldest non-terminal record first, so the
extra Development build delayed Staging. Actual Staging completion was about
66 seconds after that Development record finished. A roughly one-minute result
is a hypothesis for a similar small database, not a performance guarantee.

An apparently empty Odoo database still has core schema/modules and bootstrap
work. Optimize duplicate orchestration rather than removing safety validation.

## Leading hypothesis / code to inspect

- `apps/portal/chart/app/github.mjs`: `forkStaging()` persists a staging reservation, creates
  the GitHub branch, provisions resources/DNS, then marks the stage configured.
  It explicitly calls `deployPush()` after configuration to enqueue Staging.
- `deployPush()` recognizes a staging branch only when `stage.configured` is
  true. A branch-creation push webhook arriving during that reservation window
  can therefore be classified as Development and queued against the parent.
- `apps/portal/chart/app/builds.mjs`: `enqueue()` derives its identifier from environment,
  branch and SHA, so Development and Staging get different IDs. `refresh()`
  serializes the resulting records and migrations.

The race is strongly suggested by source ordering and the two records above.
Reproduce and verify it; do not present unobserved webhook delivery details as
proven facts. Check current source and remote state before editing.

## Implementation requirements

1. Treat an unconfigured but reserved staging branch as Staging-in-progress,
   rather than an ordinary Development branch.
2. Design durable, retry-safe handling for push events during reservation and
   partial provisioning. Do not silently lose a new branch head or rely on a
   delay to conceal the race. Account for failed/retried provisioning.
3. Deduplicate repeated GitHub deliveries and the explicit fork enqueue so one
   immutable staging branch/SHA does not create two pipelines.
4. Preserve genuine Development checks, SHA/head validation, subscriptions,
   capacity checks, deletion handling and code-only promotion behavior.
5. Retain database copying/neutralization, isolated checks, safety backup,
   maintenance, bounded upgrade, rollback and HTTP readiness gates. Preserve
   sessions and attachments; do not delete existing projects or staging data.

## Acceptance and validation

- Regression test: webhook arrives after reservation but before configured=true;
  no Development build is queued for that staging reservation.
- Test webhook duplicates and explicit-fork enqueue ordering; Staging is queued
  once, with the correct immutable head/environment.
- Test a newer push and provisioning interruption/retry; work is not dropped or
  permanently stranded. Ordinary Development branches still get normal checks.
- Use unit/integration tests first. Any live verification should use an isolated
  environment and compare queue versus execution times without removing gates.
- Run `scripts/check.sh`; update this brief and docs/CHECKPOINT.md with outcome,
  source commit, tests, measured timings and any deployed revision. Push before
  switching laptops.

## Resume instructions

Read AGENTS.md, HANDOVER.md, docs/TWO-LAPTOP-WORKFLOW.md and docs/CHECKPOINT.md.
Pull main fast-forward only, inspect git status, then create a `codex/` task branch.
Last verified portal baseline is revision 96, chart source `722d9af5fb01`; verify
again before any intentional deployment and preserve installed values and GitHub
installation ID `178586792`. The successful STG-N-1 environment is not disposable.
New staging creation has consumed slots since the eight-slot rollout: recheck
current available volumes/memory instead of assuming all eight remain free.


## Implementation — 2026-11-08 home laptop

Reserved branches now route signed pushes to their Staging environment before its
Deployment exists. Forking persists its initial immutable build intent before
creating the GitHub ref. Repeated webhooks and the final explicit enqueue reuse
the same environment/branch/SHA identifier. Pending intents remain queued until
configuration finishes; they neither run Development checks nor block ready builds
for other environments. Confirmed cleanup remains possible for failed reservations;
once configured, ordinary active-build protection applies.

A fork retry accepts a newer descendant of the reserved source snapshot after
checking GitHub ancestry, rejects unrelated branch history, and queues the latest
head after provisioning. SHA revalidation supersedes old heads before checks.
Pre-fix queued Development records for a reserved Staging branch are superseded;
completed historical records are preserved. The database-readiness wait begins
when the configured environment can be checked, rather than consuming its timeout
while provisioning is incomplete. No safety pipeline stages were removed.

Local validation: 68 Node tests (eight new signed-webhook/fork/worker regressions)
and 23 Python tests passed. Live baseline revision 96 and STG-N-1 duplicate records
confirmed. The two-Staging/project and 12/platform limits remain unchanged. With
user authorization, the older test STG-project-phases environment is selected for
cleanup to free a slot; its GitHub branch, PRD and STG-N-1 are retained.


## Completion

Deployed application source `2ec6594` in revision 97; portal memory-only revision
98 resolves reproducible cleanup OOMs and preserves that source. See
`docs/STAGING-TIMING-2026-11-08.md`: one successful Staging build, duplicate signed
pushes reuse its ID, 92.825 s reservation-to-Ready versus 146.784 s previously
(about 37% faster). Production fingerprints are unchanged; copied contacts and
attachment bytes match. HTTPS and neutralization verified. STG-N-1 is preserved;
user-authorized cleanup removed only STG-project-phases before creating the new
STG-time-dedup test environment. The two-staging/project limit is unchanged.
