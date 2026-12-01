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

### Not built: rehearsal and cutover (design, needs the owner's go-ahead and a live test)

1. **Staging rehearsal:** a Staging at the target version (its own `release`, like a Development branch) with an empty first database,
   then the existing Import Database loads the upgraded dump from Odoo. Needs: a per-Staging release in `stagingEnvironments`, the
   Staging build skipping the "mirror Production's image" rule for it, import and build using that release, and no copy of Production
   data into it.
2. **Production cutover:** a tagged build like Make Production plus an import: maintenance page, a final backup kept 90 days, the
   upgraded dump imported with the existing safety backup and restore, then `odooRelease`/`odooVersion` and the Production branch
   change on success; the old image and database return on failure. Never done without a successful rehearsal on a recent dump.
3. Open: whether OdooTec holds an Enterprise subscription code that covers customer projects, and what Odoo does for Community.
