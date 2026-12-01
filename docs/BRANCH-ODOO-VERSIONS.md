# Odoo version per Development branch

Status: steps 1 and 2 (owner "go ahead", 2026-12-01). Not deployed. Step 3, the Upgrade tab (moving Production to
another Odoo version), is not built: it waits for the owner's choice of data-upgrade tool.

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
