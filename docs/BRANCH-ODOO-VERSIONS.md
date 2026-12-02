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

### Built, off by default: test upgrade transfer to Odoo

Owner approvals 2026-12-01: use Odoo's own service with OdooTec's contract for **test requests only**, and the network rule
"the upgrade Job only, to Odoo's upgrade hosts, TCP 443 and 32768-60999".

- `POST /api/project-upgrade-test?project=&version=[&backup=]` (administrators, same-origin, header
  `X-HMLAB-Confirm-Project` = the project name, typed on the page): sends the newest completed Production backup (or the
  named one, checked like a restore source) to Odoo as `test --dump <zip> --target <version> --no-restore`. Never
  `production`. One running transfer per project; only projects in `upgradeService.allowedProjects`.
  `GET /api/project-upgrade` adds `transfer: {enabled, allowed, transfers[]}`. Audit: "Send test upgrade to Odoo".
- **Each project's own Odoo subscription code** (owner decision 2026-12-02; replaces the one platform-wide Secret
  `odoo-upgrade-contract`). A project administrator enters it once in the Upgrade tab ("Odoo subscription code", a
  password field). `POST /api/project-upgrade-contract?project=` with JSON body `{code}` (never the query string) stores
  or replaces it; `DELETE` removes it. It lives in the Secret `odoo-upgrade-contract-<project>` (key `contract`) in
  `odoo-upgrade`. Write-only: the portal's Role there has `create`, `update` and `delete` on Secrets and no `get`, `list`
  or `watch`, so nothing can read a code back; the project record keeps only who set it and when (`odooUpgradeCodeAt`,
  `odooUpgradeCodeBy`), which `GET /api/project-upgrade` returns as `transfer.contract: {set, setAt, setBy}`. An
  admission policy lets the portal write only Secrets named `odoo-upgrade-contract-<hmlab.io/project label>` with the one
  key, and lets a transfer Job reference only its own project's Secret. Test requests and Production upgrades refuse
  ("Enter this project's Odoo subscription code in the Upgrade tab first.") until a code is set. Removing a code is
  refused while a transfer of the project runs; deleting the project removes it. Audit: "Set Odoo subscription code" /
  "Remove Odoo subscription code" (the code is never recorded). `allowedProjects: ['*']` opens the feature to every
  project; HMLAB still lists platform test projects only.
- **Versions Odoo does not support yet** (owner request 2026-12-02, after Odoo answered the first 20.0 test request
  with "Invalid upgrade target version 20.0 for aim 'test' and hosting 'paas'"): `upgradeService.unsupportedVersions`
  (for example `["20.0"]`). For those targets the Upgrade tab says "Odoo's upgrade service does not support upgrades to
  Odoo X yet", hides Send test upgrade and the Production upgrade, and the portal refuses both before anything is sent.
  The Development branch and rehearsal Staging stay available for preparing code. Remove the entry when Odoo opens the
  version (`--set-json` on platform-setup). Odoo's own "Invalid upgrade target version" refusal is shown in the same words,
  with Odoo's line kept after it.
- `upgrade-transfer.mjs` creates the Job in namespace `odoo-upgrade` (`templates/upgrade-transfer.yaml`: restricted Pod
  Security, default deny, the portal may only create Jobs and ConfigMaps there, and write (never read) projects' codes). The Job has no service account token, no
  retries (`backoffLimit: 0`, so nothing is re-sent on its own), a read-only root and gets one-object signed URLs (SigV4
  presign: GET the backup for 15 minutes, PUT the result and report until the deadline), never storage keys.
  Egress: DNS, the backup storage address and, on 443 and 32768-60999, public addresses (`publicEgress: true`, owner
  decision 2026-12-01) or only `odooCIDRs` (each /16 or narrower). Odoo's tool gets its worker host (`assigned_host_uri`,
  HTTPS and rsync over SSH on a port chosen per transfer) only after the request is created, so a fixed list breaks runs;
  upgrade.odoo.com itself was 34.76.173.61 on 2026-12-01. Private, CGNAT and link-local ranges stay blocked.
- `upgrade-runner.py` (stdlib): checks the backup's size and sha256, checks Odoo's tool against `toolSha256` before
  anything is sent, runs it with stdin closed and a fresh TMPDIR (its two questions then fail the run instead of
  waiting), redacts the contract, the request's secret token (it lets anyone download the result) and every URL from the
  log, packs what the tool downloads beside the input (dump, `filestore/`, `upgrade-report.html`, `upgrade.log`) as
  `upgraded.tar.gz` in `<backups prefix>/odoo-upgrades/<project>/<id>/` and stores a report (status, dump name, size,
  sha256; never the token). Results are removed after 7 days, when the list is read.
- Tool review 2026-12-01: `https://upgrade.odoo.com/upgrade`, 47,498 bytes, sha256
  `55f2e07f2697aa84399d97b556961f33f72c25127731e08632e4f52f1a204bef` (same bytes morning and evening). It honours
  `UPGRADE_SERVER_NAME` and `SSL_VERIFICATION=0`; the runner never passes them.
- Runner image `images/odoo-upgrade-runner` (published by `publish-images.yml`): python3, openssh-client, rsync and the
  PostgreSQL client (the tool checks psql), uid 1000. The platform Odoo images lack ssh and rsync.
- First live runs 2026-12-01 (odoo18ee-test, 18.0 → 19.0): with a `.zip` input Odoo returns `upgraded.zip` (Odoo ZIP
  backup) beside it; the whole run took about 70 seconds. Odoo skips modules it has no code for (here the platform's own
  `hmlab_shared_state`, "not installable"); the import validation installs/updates it with the target image.
  The tool can print `ERROR:` and still exit 0 (an unknown subscription code); the runner then fails with Odoo's message.
- Load into the rehearsal Staging (built, needs a live test): `POST /api/project-upgrade-import?project=&transfer=&branch=`
  (administrators, same-origin; the Upgrade tab shows "Load into rehearsal Staging" on a succeeded `.zip` result when the
  project's rehearsal Staging runs the result's version). `upgradeTransfer().result` checks the Job succeeded, the
  report (status, sha256, size, `file` ending `.zip`) and the 7-day limit; `projectImports().restoreUpgrade` accepts only
  a rehearsal Staging at that version and queues an import whose source is the stored `upgraded.tar.gz`
  (`IMPORT_SOURCE_MEMBER`: the worker checks the tar's sha256 and size, then copies only that regular file out as
  `source.zip`). From there it is the usual import: isolated validation on the Staging's code, the typed confirmation in
  that Staging's Backups tab, safety backup, apply, readiness and rollback. Production is never a target.
- Not yet: a download button. Results stay in backup storage for 7 days.

Enable (administrator, on HMLAB):
1. Review Odoo's tool once: download `https://upgrade.odoo.com/upgrade`, read it, record its sha256 as `toolSha256` and
   create `kubectl -n odoo-upgrade create configmap odoo-upgrade-tool --from-file=upgrade.py=<reviewed copy>`.
2. Each project's administrator enters that project's Odoo subscription code in its Upgrade tab (nothing to create by
   hand). Before 2026-12-02 one platform Secret `odoo-upgrade-contract` served every project; it is no longer read and
   can be deleted once each test project has its own code.
3. Set `upgradeService.image` to the published `odoo-upgrade-runner` digest and `toolSha256`.
   Copy the registry pull Secret into `odoo-upgrade` under the `pullSecret` name (HMLAB: `hmlab-registry-pull`).
4. Set `enabled: true` and deploy platform-setup.
   The namespace exists only after that deploy, so steps 1 and 2 run right after it (the first Job waits for them).

### Built, needs a live run: Production upgrade (step 4)

Owner decisions 2026-12-02: test requests on the platform's test projects only (Odoo returns a neutralized database, so
Production gets scheduled actions and mail servers off, which is fine on HMLAB test projects); a production-request mode is
built but off (`upgradeService.productionRequests: false`), because Odoo counts production requests against the contract
that the owner's Odoo.sh project shares.

- **Where:** Upgrade tab, step 4, "Review Production upgrade to X", shown where test upgrades are allowed for the project.
  `GET /api/project-upgrade-production?project=` is the preview; `POST` with the typed project name
  (`X-HMLAB-Confirm-Project`) and the reviewed `productionSha` and `rehearsalSha` starts it. Audit: "Upgrade Production".
- **Gate** (`production-upgrade.mjs` `productionUpgradePreview`): not SaaS or Odoo 10; transfers enabled and the project in
  `allowedProjects`; no Production branch change running; a configured rehearsal Staging whose release is a newer version
  this project can move to; a completed load of an upgraded database into it at that version; the rehearsal Ready and running
  its branch head; that build's sources still kept; Production Ready and running its branch head; no build, import, restore
  or backup running.
- **Code that goes live:** `builds.mjs` `upgradeTemplate`: Production's own pod template (env, secrets, volumes, args)
  passed through `candidate()` with the build the rehearsal Staging runs (image, addons path, sources), plus the rehearsal's
  platform module volume and pull secrets. Production therefore runs exactly the commit and image tested on the rehearsal.
- **Phases** (an import record, `project-imports.mjs`): `upgrade_quiescing` (maintenance, Production at 0) →
  `upgrade_backup` (final backup, type `upgrade`, kept 90 days; also the safety backup) → `upgrade_sending` (that backup to
  Odoo through `upgrade-transfer.mjs`; a request already made from it is reused) → `upgrade_waiting` (polled on every pass
  without holding the one-import-at-a-time slot) → `validating` (isolated check on the new version and code) → `applying`
  (no second confirmation; Production is still in maintenance) → `starting` (new template, readiness) → `committing`.
- **Committing:** the project record gets `odooRelease`/`odooVersion` of the new release (Development branches whose own
  release is now Production's follow Production again) and `lastProductionUpgrade`; a record failure is retried. Then an
  upgrade commit (tree of the rehearsal commit, parents: Production head and the rehearsal commit) goes on the Production
  branch and its build is queued; it finds nothing to install. If the branch moved during the upgrade or GitHub refuses,
  the upgrade still completes with a warning to merge the rehearsal branch.
- **Failure:** before `applying` (backup failed, Odoo failed, wrong version returned, check failed, internal error)
  Production restarts unchanged and the record ends `failed`. After it (apply or readiness failed) the final backup is
  restored with the previous code and template (`rolled_back`), the usual import rollback.
- **Downtime:** from the final backup until Production is Ready on the new version, including Odoo's processing time
  (the transfer Job's limit is 6 hours). Pushes to the project during that time fail their build (Production is locked).
- **After:** other Staging branches still hold the old version's data; Rebuild them for a fresh copy of the upgraded
  Production. The rehearsal Staging keeps running and counts as an ordinary Staging on the new version (delete it to make a
  new rehearsal). The `upgrade` backup stays restorable only while Production runs the old version, so restore it through
  an administrator after the upgrade.
- **Open:** confirm with Odoo whether using the shared subscription code for test requests can affect the Odoo.sh project
  that uses it (the docs do not say); never put the code in the repo, chat or an Odoo instance. The `production` mode of
  Odoo's tool with `--dump` is untested.
