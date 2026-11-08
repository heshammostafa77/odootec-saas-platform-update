# Pending task: avoid duplicate Development builds during Staging creation

Status: **Pending — continue from the home laptop.**
Requested by the user on 2026-11-08 after inspecting actual build timings.
This commit records the next implementation task; it does not implement or deploy
its fix. Preserve existing healthy staging environments while investigating.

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

- `chart/app/github.mjs`: `forkStaging()` persists a staging reservation, creates
  the GitHub branch, provisions resources/DNS, then marks the stage configured.
  It explicitly calls `deployPush()` after configuration to enqueue Staging.
- `deployPush()` recognizes a staging branch only when `stage.configured` is
  true. A branch-creation push webhook arriving during that reservation window
  can therefore be classified as Development and queued against the parent.
- `chart/app/builds.mjs`: `enqueue()` derives its identifier from environment,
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
