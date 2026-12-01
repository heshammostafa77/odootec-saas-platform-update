# Change Production branch

Status: phase 1 (keep Production data). Plan and decisions: owner approved on 2026-12-01
(plan document "Change Production branch: feature plan"; 90-day backup, phase 1 = keep data only).

A project administrator can make a **Development** branch the branch that feeds Production. Production keeps
its database, attachments, sessions, address, DNS, Connect hostname, runtime settings and backup schedule. The
old Production branch becomes a Development branch. This is the Odoo.sh "move Production to Development, then
Development to Production" swap, done as one guarded step.

## How Odoo.sh does it, and what we do differently

Odoo.sh (branches documentation, 18.0) allows one Production branch. Production can only be dragged to
Development, and a Development branch can move to Production only when there is no Production branch, so a swap
takes two drags. The documentation does not say what happens to the old Production database and documents no
backup for the step.

Here Production belongs to the project, not to a branch: the Production Deployment, PostgreSQL cluster, host,
DNS record and RustFS backups are keyed by the project name, and only `data.branch` on the project record names
the branch that feeds it. The change therefore never moves data or the address, and it always takes a backup.

## User flow

- **Development branch → Make Production** (branch toolbar, or the Actions menu in the compact designs).
- **Drag a branch onto Production**: a choice between *Merge into PRD* (unchanged behavior) and *Make this the
  Production branch*.
- **Production → Branch Settings → Production Branch** explains both and the GitHub default-branch follow-up.

The dialog shows what happens (data kept, backup first, same address, old branch becomes Development, automatic
undo) and the comparison between both branches. It needs passed Development checks for the exact latest commit
of the new branch and the typed project name. A Staging branch must first have its Staging environment deleted
(*Delete Staging* keeps the Git branch); it is then a Development branch.

While the change runs, the project page shows *Changing the Production branch from X to Y: <phase>*; the result
stays visible for a week. Builds shows the Production build *Make Y the Production branch (was X) via OdooTec*.

## What happens (`production-branch.mjs`, `builds.mjs`)

1. **Preview and gates** (`GET /api/project-production-branch?project=&branch=`, project administrators): not a
   SaaS subscription or demo, provisioned and not suspended, no change running, the target is not the current
   branch or a Staging branch, no pending branch deletion for either branch, off-site backups with the pre-update
   backup enabled, Production Ready on its latest commit, no build, import or restore running.
2. **Start** (`POST`, same-origin, `X-HMLAB-Confirm-Project`, the reviewed `currentSha` and `targetSha`), under
   the project lock: the project record gets `branch` = the new branch, `productionChange` (id, from, to, SHAs,
   by, phase `building`) and `formerProductionBranches`; then a Production build of the new branch's head is
   queued, tagged `branchChange` and with its own build id (so an earlier Development build of the same commit
   does not hide it). If queuing fails, the record is put back at once.
3. **The normal Production pipeline** runs it, with three differences for a tagged build:
   - the check refuses modules whose version in the new branch is lower than in the database
     (`BUILD_REFUSE_OLDER_MODULES`; Odoo does not downgrade). Installed modules of the old branch that are
     missing from the new one already fail the check (*Uninstall removed addons before deleting their source*);
   - never the live (zero-downtime) path: maintenance page, Odoo stopped, local rollback dump;
   - the off-site backup is type `branch-change`, *Before Production branch change from X to Y*, labelled with
     the old branch, kept **90 days** (`backup-worker.py`), restorable from Backups.
   Upgrade, readiness and restore-on-failure are unchanged.
4. **Reconciler** (every 5 s, `reconcileProductionChange` in `github.mjs`) follows the newest tagged build:
   - `succeeded` → change `completed`; Development checks are queued for the old branch's head;
   - `failed`, `rolled_back`, `superseded` (with no newer tagged build), `skipped`, or nothing queued after
     3 minutes → `branch` goes back to the old branch (only if the record still names the new one), change
     `failed`; the old branch is rebuilt as Production only if it moved during the change;
   - `recovery_required` → change `recovery_required`; the branch stays and an administrator follows the usual
     Production recovery.
   A push to the new branch during the change is tagged too and the change follows it.

Other effects:

- A Production build whose branch is no longer `data.branch` is superseded before checks or rollout (for
  example a retry of an old Production build of the former branch).
- Backups of former Production branches stay listed and restorable (`formerProductionBranches`).
- *Roll back this update* is refused for the change build; change the branch back instead, or restore the
  *Before branch change* backup.
- Audit log: *Change Production branch*, detail *Make Y the Production branch*.
- GitHub is not changed. The portal cannot change the repository's default branch (the app has no
  Administration permission); the owner sets it on GitHub, and moves branch protection rules if any.

## Not in phase 1

Plan B (start Production on a fresh database), plan C (start from a chosen backup), moving the old branch to
Staging with a neutralized copy, a 7-day Undo button, and dragging the Production branch itself. Promoting a
Staging database to Production is not offered (it is neutralized and has drifted from Production).

## Testing

Unit: `apps/portal/tests/production-branch.test.mjs`, the branch-change cases in `builds.test.mjs` and
`project-backups.test.mjs`, `test_build_archive.py` (older-module refusal), `test_backup_retention.py`
(90 days), `apps/ui/tests/branch-actions.test.mjs`.

Live (after deploy, owner approval needed): on the disposable `build-e2e-test` project, make a Development
branch Production and back again; a branch with an older module version must fail at the check with Production
unchanged; a branch whose upgrade fails must roll back and return the record to the old branch.
