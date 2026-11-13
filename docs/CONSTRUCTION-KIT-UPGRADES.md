# Construction Kit updates for existing subscriptions

The Kit release repository is `heshammostafa77/construction-saas-kit` on
`main`. The package mapping pins a source SHA and runtime for new signups.
Existing subscriptions run independent repositories, so publishing a new Kit
pin does not upgrade any existing database.

## Release procedure

1. Review the diff from the last published Kit SHA. List the changed addons,
   manifest version bumps, dependencies, migrations, and any runtime changes.
   Keep a separate release for a major Odoo version migration. Use a PR to
   review the release, and record its exact source SHA.
2. Compare the source diff with each tenant's deployed PRD SHA and Git tree.
   Apply the reviewed changes to the tenant's own branch, preserving its
   customizations. Record both the Kit SHA and the resulting tenant commit.
   A clean comparison with no new release requires no deployment.
3. Bump the manifest version for each installed addon that needs an Odoo
   update. An addon placed in the repo is normally available for installation.
   For a required new addon, declare it as a dependency of an installed
   addon whose version is bumped, or plan a separate installation step.
   Use idempotent migration scripts for changes to existing records.
4. Rehearse on a disposable subscription using representative data. For a
   tenant-specific check, use neutralized Staging or HMLAB's isolated PRD build
   check. Verify Odoo login and the affected workflow, module versions, data
   fingerprints, logs and resource headroom. Test new signup separately before
   repinning the package if the release changes the bootstrap.
5. Schedule one tenant at a time in an agreed maintenance window. Confirm
   there is no active build, import or recovery. Record a private verified
   backup, the old serving SHA and the release SHA. Promote the approved
   tenant commit to PRD. HMLAB checks a database copy, stops Odoo writes,
   creates the rollback snapshot, upgrades the live database and reopens
   traffic after readiness succeeds.
6. Check HTTPS login, the changed workflow, logs, HTTP errors, and database
   activity before advancing to the next tenant. Record each outcome.
   Promote code only. Keep each customer's own Production database.

## Rollback

If the live upgrade or readiness fails, let HMLAB restore its pre-upgrade
snapshot and previous serving revision. Confirm the restore job succeeded,
the build reached `rolled_back`, the previous code is serving, and data
checks match. The failed Git commit can remain at PRD while the previous
revision serves. Follow with a reviewed corrective commit before promoting
again.

If an upgrade has already reopened traffic, stop writes and capture a
current backup before deciding how to recover. Prefer a forward correction
if customers have entered data since promotion. Restoring the pre-upgrade
database can discard those writes. Reconcile them explicitly before any
database restore. Reverting Git alone cannot reverse an Odoo migration.
