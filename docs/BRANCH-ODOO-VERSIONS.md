# Odoo version per Development branch

Status: steps 1 and 2 (owner "go ahead", 2026-12-01) and the read-only start of step 3. Not deployed.
Step 3 moves Production to another Odoo version. Owner decision 2026-12-01: use **Odoo's own upgrade service**
(upgrade.odoo.com), as a guided flow.

Plan and Odoo.sh findings: the plan page "Per-branch Odoo versions" (project thread, 2026-12-01).

## Rules

- Production's release is the project's own (`odooRelease`, `odooVersion`, `odooEdition`), set at creation.
- **Staging** holds a copy of Production's database, so it always runs Production's version.
- A **Development** branch may choose another version of the project's edition (Branch Settings → Odoo Version, or
  the version select in the "+" Create Development branch dialog). A branch with no choice follows Production.
- Odoo 10 stays project-wide (restricted, Python 2 runners, no Development instances). SaaS subscriptions and demos keep
  one version. Edition is never chosen per branch.
- Merging into Staging or Production, and Make Production, need the same version as Production. Development into
  Development only warns. Moving Production to another version will be an upgrade (step 3), not a merge.

## Where it lives

- `apps/portal/chart/app/branch-releases.mjs`: `branchReleases`, `choosableReleases`, `developmentRelease`, `branchVersion`,
  `withBranchRelease`, `mergeVersionCheck`. The choice is the project record's `branchReleases` (JSON, branch → release id).
  A release id must be in the administrator catalog (`odoo-releases.mjs`), have the project's edition and not be restricted.
  An id that leaves the catalog falls back to Production's release.
- `development-instances.mjs` `developmentPilot`: a branch with its own release carries `developmentRelease`, `odooRelease`
  and `odooVersion`, so Connect, Logs and the runtime follow it.
- `project-workload.mjs`: such an instance uses the catalog release's image, addons path, shared-state ConfigMap and pull
  secret instead of reading Production's Deployment.
- `builds.mjs`: a Development build stores the branch's version (`state.version`) and, for its own release, replaces the
  image, base image (so `requirements.txt` layers are cached per release), addons path, shared-state volume and pull secrets.
  A branch that follows Production builds exactly as before.
- `github.mjs`: `PATCH /api/projects?project=&branch=&branchRelease=<id|inherit>` (administrators, same-origin, no
  active build; Development branches of ordinary projects only; audit "Change branch Odoo version"). A change removes
  the branch's running instance (its image, module and database belong to the old version); the next push or
  Rebuild creates it again. `POST /api/development-branch` takes an optional `release` and saves it before the branch exists.
  The project payload has `releaseChoices`, `branchReleases` and a per-instance `odooVersion`. Deleting a branch removes its entry.
- `project-merge.mjs` and `production-branch.mjs`: the guards (a merge preview also carries `versionWarning`).
- UI: Branch Settings (`BranchVersion`), the "+" dialog, and a branch-list version marked when it differs from Production.

## Not covered

A Community project can only choose 20.0 until Community 18.0 and 19.0 images are added to `odooReleases`. Package images
(`project-deps/<project>`) multiply per release and file; no clean-up of old cache entries was checked.

## Upgrade tab (step 3)

### Built: readiness (read-only)

Production Branch Settings → **Upgrade Odoo Version** (`project-upgrade.mjs`, `GET /api/project-upgrade`, administrators). It lists the
newer releases of the project's edition (never Odoo 10), the Development branches that already chose one with whether their
latest commit passed checks, the newest completed Production backup, and the documented steps. It sends nothing to Odoo and
changes nothing. SaaS, demos, unprovisioned and Odoo 10 projects get a plain reason instead.

### What Odoo's service needs (read 2026-12-01 from the Odoo 18.0 upgrade docs and upgrade.odoo.com)

- Enterprise: "upgrading a database to the most recent version of Odoo is free". The upload form has an "Enterprise subscription
  code" field (whether it is required is not stated). **Community is not mentioned.**
- Self-hosted: `python <(curl -s https://upgrade.odoo.com/upgrade) test|production -d <db> -t <version>` or a web form after sign-in.
  No API is documented and how the command-line tool signs in is not described. The result link goes by email and only the
  person who submitted the request can download it. The submitted copy has no filestore. The dump goes to Odoo's platform
  (their privacy policy); the location is not stated.
- A test upgrade works on a copy; a production upgrade is expected within 3 days of a successful test, takes the database offline and
  cannot be reverted by Odoo. Custom modules must already exist for the target version.

### Built: rehearsal Staging (needs a live test before it is trusted)

`POST /api/project-upgrade-rehearsal?project=&source=&branch=` (administrators, same-origin) creates a Staging at the newer
Odoo version on an **empty database**: `stagingEnvironments` entry with `rehearsal: true` and `release`. Gate
(`rehearsalGate`): `source` is a Development branch set to a newer release of the project's edition, its latest commit passed
Development checks, and the project has no other rehearsal Staging. The new GitHub branch is created at `source`'s commit.
Differences from an ordinary Staging fork:

- `provisionProject`: no CloudNativePG import and no `externalClusters`, no policy to reach Production's database, the image,
  addons path, shared-state module and pull secret come from the release (Production's Deployment is not read).
- Builds: the "Staging mirrors Production's image" rule is skipped; Production data is never copied (`freshData` is dropped, also for
  Rebuild with fresh data); the Staging's version is the release's, so Production backups are refused by the existing version check.
- `branchVersion(..., 'staging')` returns the rehearsal's version, so merging it into Production or Staging is refused.
- UI: the Upgrade section offers "Create rehearsal Staging" for a branch whose checks passed; the Staging then shows Odoo's version.

Not yet tested on the cluster: the first build of an empty Staging at another version (it follows the new-Production first build
path), and Import Database into it. Test on a throwaway project first.

### Not built: Odoo transfer, Start Upgrade and cutover (design)

1. **Transfer Job:** a locked-down Job runs Odoo's tool (read from its source on 2026-12-01: `test|production`, `-d` or `--dump`
   (.sql/.dump/.zip), `-t` target, `-c` contract number, `-x` download without restoring, `-e/--env`; sign-in is the contract number
   plus an SSH key the tool creates itself; no login). A reviewed copy pinned by checksum, not downloaded fresh; contract number in
   a Secret; no service account; egress limited to Odoo's upgrade hosts (docs: TCP 443 and ports 32768-60999, needs an approved
   network rule). Prompts only when tools are missing or an earlier request was interrupted. Test requests only until the owner
   approves production use of the code.
2. **Odoo.sh-style Start Upgrade** on Production and on the rehearsal Staging: target select, warning and danger notices (no recent
   successful rehearsal), production waits for the next commit of the upgrade branch, maintenance, final backup kept 90 days, the
   upgraded dump imported with the existing safety backup, `odooRelease`/`odooVersion` and the Production branch change on success,
   revert on failure.
3. Open: confirm with Odoo whether using the shared subscription code for test requests can affect the Odoo.sh project that uses it
   (the docs do not say); never put the code in the repo, chat or an Odoo instance.
