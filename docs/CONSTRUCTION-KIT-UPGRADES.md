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
   Use the addon's directory name in `depends` and match the target Odoo
   series in manifest versions. Check the compressed archive and individual
   addon files against the HMLAB build limits. Use idempotent migration
   scripts for changes to existing records.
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

## Store Admin Updates

Use **Store Admin → Updates** and choose a SaaS package to review managed
tenants against its approved pin in HMLAB **Settings → SaaS Packages**.
Construction, Property Management and Fund Management use the same upgrade
workflow once their Kit is linked and pinned. The
tab shows the serving tenant commit, recorded installed Kit release, pinned
source commit and latest promotion status. The installed release shows
**Unknown** when HMLAB has no recorded Kit revision or no serving commit.
When the tenant has a recorded applied Kit revision,
Updates only offers a pin that is ahead in Git. Older pins are labelled
and divergent or unverified history requires GitHub review. It uses the
existing package pin, so publishing a pin
also affects future signups. Publishing a pin does not enqueue a rollout.

Choose **Review update**, confirm the exact Odoo hostname and start one
tenant at a time. Store will refuse a stale serving revision, a changed
pin, an active build or import, and a tenant awaiting recovery. Git merges
use the last applied Kit release or a verified seed tree. Conflicting
tenant changes require review in GitHub, except for a single Construction
bootstrap manifest conflict with additive dependencies, matching manifest
fields and a newer version on the same Odoo series. In that case HMLAB
preserves both dependency lists and uses the newer Kit version. The promotion runs the same
HMLAB isolated checks, maintenance, snapshot and automatic rollback as
ordinary PRD builds.

To approve a rollout, select eligible customers in Store Admin → Updates,
choose **Review rollout**, and confirm the release and customer order.
Choose **Upgrade now** or **Schedule upgrade**. The date and time use the
browser time zone shown in the form. HMLAB records the corresponding UTC
time and starts at or after that time, including if the browser is closed.
One customer runs at a time. A blocked, failed, rolled-back, superseded or
recovery-required update pauses the rollout. Review that customer's build
and backup, then cancel the paused rollout and approve a new selection for
the remaining customers. Cancelling a scheduled rollout prevents it from
starting. The most recent rollout is shown in Updates.

## Rollback

If the live upgrade or readiness fails, let HMLAB restore its pre-upgrade
snapshot and previous serving revision. Confirm the restore job succeeded,
the build reached `rolled_back`, the previous code is serving, and data
checks match. The failed Git commit can remain at PRD while the previous
revision serves. Follow with a reviewed corrective commit before promoting
again. If a push appears to be missing, look up the exact SHA in the
GitHub App's recent deliveries. An HTTP 202 response with a build ID
identifies the HMLAB build to monitor. Recheck that ID before resubmitting
the push.

If an upgrade has already reopened traffic, stop writes and capture a
current backup before deciding how to recover. Prefer a forward correction
if customers have entered data since promotion. Restoring the pre-upgrade
database can discard those writes. Reconcile them explicitly before any
database restore. Reverting Git alone cannot reverse an Odoo migration.
