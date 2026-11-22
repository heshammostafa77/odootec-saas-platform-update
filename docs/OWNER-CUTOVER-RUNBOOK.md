# Owner cutover runbook: `heshammostafa77` to `heshammostafa07`

Step-by-step procedure for the CHECKPOINT pending item "move the portal owner to the personal account
`heshammostafa07`". The scope is in [OWNER-MOVE-INVENTORY.md](OWNER-MOVE-INVENTORY.md). This runbook was
prepared on 2026-11-22 from the code on `main` and read-only checks of the live cluster. Nothing was
changed while preparing it.

**Ask the owner before each step.** Steps marked **(owner)** are done by the owner on GitHub or in the
portal. The others run on cp01 with `sudo -n kubectl/helm --kubeconfig /etc/kubernetes/admin.conf`.

## What moves

| Item | Now | After |
|---|---|---|
| Repositories | `heshammostafa77/{construction-saas-kit, build-e2e-test, hmlab-ee20-verify}` | `heshammostafa07/…` (same repository IDs: 1455337770, 1461133477, 1447511000) |
| HMLAB GitHub App (ID 5612858) | owned by and installed on `heshammostafa77`, installation `184677538` | owned by and installed on `heshammostafa07` (All repositories), new installation ID |
| Records `project-construction-saas-kit`, `project-build-e2e-test`, `project-hmlab-ee20-verify` | `fullName`, `repository` name `heshammostafa77` | `heshammostafa07` |
| Package `construction` (`portal_catalog.saas_package_repositories`) | `source.repository = heshammostafa77/construction-saas-kit` | `heshammostafa07/construction-saas-kit` |
| `platform-setup` values | `github.owner heshammostafa77`, `ownerId 86922782`, `allowedUsers [heshammostafa77]`, `installationId 184677538`, `managedSaasReleases.9a9ef4fc-….repository heshammostafa77/construction-saas-kit` | `heshammostafa07`, `12446144`, `[heshammostafa07]`, new ID, `heshammostafa07/construction-saas-kit` |

**Does not move:**
- the 20 retired `saas-*` records and repositories;
- `odootec-saas-platform` and the other source and template repositories;
- the demos engine. Its App (5838461) stays on `heshammostafa77`, and its only template is
  `heshammostafa77/odootec_hr_demo`, which stays;
- the customer project `gh-heshamoscp-project2`.

## Findings from the code check (2026-11-22)

1. **No code change is needed.**
   - Pushes are matched to projects by repository ID (`deployPush`), and a transfer keeps the ID.
   - Builds read `fullName` from the record when a build starts, so only a build in progress would
     carry the old name.
   - Every owner check compares a repository's owner with `github.owner`: `eligible`,
     `installationToken`, `currentKitRelease`, managed SaaS `head`, and the release check in
     `readRelease`. These hold once the records, the package source and the values all name
     `heshammostafa07`.
2. **Connect does not need the 8 Odoo restarts.**
   - The inventory expected Connect to depend on `HMLAB_CONNECT_USER`. Only the version 1 modules
     (`hmlab_shared_state_v1`, `…_legacy_v1`) compare the ticket `sub` with it.
   - The live setting is `connectTicketVersion: 2`. `hmlab-ee20-verify` mounts
     `project-shared-state-v2`, and the other two use bundled modules, which require version 2
     (`odoo-releases.mjs`).
   - The variable becomes stale but harmless, and the next build or settings change re-renders it.
   - There are 8 deployments, not 6:
     - `build-e2e-test`: Production and 2 Staging;
     - `hmlab-ee20-verify`: Production and 2 Staging;
     - `construction-saas-kit`: Production and 1 Staging.
3. **Retired subscriptions lose two features after the switch.**
   - Their records still name `heshammostafa77`, and the App is no longer installed there.
   - **Restore from final backup** is refused: the restore path requires
     `fullName == <owner>/<slug>` (`github.mjs`, managed restore). Their final backups remain in
     RustFS, so a restore would need these repositories transferred too.
   - **Archive repository** treats a repository of another account as the customer's own. It returns
     "done" without archiving.
   - So archive `saas-ff65…` (aqary) and `saas-d37ca2a5…` **by hand before the window** (both still
     unarchived on 2026-11-22). Otherwise their purge records will say archived when they are not.
4. **`construction-kit-rollout` needs no change.** It holds a finished rollout (`phase: succeeded`).
   Only a rollout in progress compares its `source`, and the next rollout replaces the state.
5. **Only the GitHub values differ for the cutover deploy.** Rendering `main` with the live values
   against revision 265 shows two other differences:
   - `defaults.json` gains `stopDelay 300` and `smartShutdownTimeout 30` (#356). These apply to newly
     initialized clusters only; the 9 project clusters stay at 1800/15.
   - `infrastructure-history.mjs` changes (#359).

   Deploy these first as a separate upgrade (step P3) so that the cutover diff is the GitHub values
   only.

## Before the window

- **P1 (owner).** Archive `heshammostafa77/saas-ff65dbe7d73943a3a8c09ae46` and
  `heshammostafa77/saas-d37ca2a5dda24417baa60ecc2` on GitHub (Settings → Archive this repository).
- **P2 (owner).** Decide whether the retired clients must stay restorable from their final backups.
  - If yes, add their repositories to the transfer in W1 and to the SQL in W3. Use the inventory's
    record list.
  - If no, nothing more is needed.
- **P3.** Deploy current `main` to `platform-setup` as its own upgrade, with
  `--reset-then-reuse-values` and the usual render, diff and verification. The expected diff is
  finding 5.
- **P4 (owner).** Sign in to the portal as `heshammostafa07` and choose Disconnect GitHub. This removes
  its customer row in `portal_catalog.github_accounts` (github_id 12446144, no projects). Check
  afterwards:

  ```bash
  sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf -n hmlab-platform exec platform-db-2 -c postgres -- \
    psql -d platform -At -c "select count(*) from portal_catalog.github_accounts where github_id=12446144"
  ```

  The count should be 0. Retake the primary name with
  `kubectl -n hmlab-platform get cluster platform-db -o jsonpath='{.status.currentPrimary}'`.
- **P5.** Make sure no repository named `construction-saas-kit`, `build-e2e-test` or `hmlab-ee20-verify`
  exists on `heshammostafa07`, or the transfer fails. None existed on 2026-11-22.

## Window

Expected length: about 30 minutes. Builds, push webhooks and Staging actions for the three projects
stop from W1 until W4 is verified. The Odoo sites keep running throughout.

**W0. Freeze and save.**

```bash
K="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf"; H="sudo -n helm --kubeconfig /etc/kubernetes/admin.conf"
umask 077; D=~/.hmlab/owner-cutover-$(date -u +%Y%m%d-%H%M); mkdir -p $D
$K -n hmlab-projects get jobs -o json | python3 -c 'import json,sys;print([j["metadata"]["name"] for j in json.load(sys.stdin)["items"] if j["status"].get("active")])'
$H history platform-setup -n hmlab-platform --max 1
$H get values platform-setup -n hmlab-platform -o yaml > $D/values-before.yaml
P=$($K -n hmlab-platform get cluster platform-db -o jsonpath='{.status.currentPrimary}')
$K -n hmlab-platform exec $P -c postgres -- psql -d platform -c "\copy (select name, uid, revision, data from portal_catalog.records where name in ('project-construction-saas-kit','project-build-e2e-test','project-hmlab-ee20-verify')) to stdout" > $D/records-before.tsv
$K -n hmlab-platform exec $P -c postgres -- psql -d platform -c "\copy (select package, source, revision from portal_catalog.saas_package_repositories where package='construction') to stdout" > $D/package-before.tsv
wc -l $D/*.tsv   # 3 and 1
```

- Continue only if the job list is empty and no project shows a build, deletion or Staging action in
  progress in the portal.
- `$D` is outside Git. Keep it until the rollback window ends.

**W1 (owner). Transfer the three repositories.**
- On `heshammostafa77`, open each repository's Settings → Transfer ownership → `heshammostafa07`.
- Accept each transfer from `heshammostafa07`'s e-mail.
- GitHub redirects the old URLs.

**W2 (owner). Move the App.**
- In `heshammostafa77` Settings → Developer settings → GitHub Apps → HMLAB App → Advanced, choose
  Transfer ownership → `heshammostafa07`, and accept on `heshammostafa07`.
  - GitHub deletes installation `184677538` at this point.
  - The App ID, private key and webhook secret survive.
- Then, as `heshammostafa07`, install the App on **All repositories**.
- Note the new installation ID from the URL `/settings/installations/<id>`.

**W3. Rewrite the records and the package source in one transaction.**

```bash
$K -n hmlab-platform exec -i $P -c postgres -- psql -d platform -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE portal_catalog.records
   SET data = data || jsonb_build_object(
         'fullName',   'heshammostafa07/' || split_part(data->>'fullName','/',2),
         'repository', 'https://github.com/heshammostafa07/' || split_part(data->>'fullName','/',2)),
       revision = nextval('portal_catalog.record_revision')
 WHERE name IN ('project-construction-saas-kit','project-build-e2e-test','project-hmlab-ee20-verify')
   AND data->>'fullName' LIKE 'heshammostafa77/%';
UPDATE portal_catalog.saas_package_repositories
   SET source = jsonb_set(source, '{repository}', '"heshammostafa07/construction-saas-kit"'),
       revision = gen_random_uuid()
 WHERE package = 'construction' AND source->>'repository' = 'heshammostafa77/construction-saas-kit';
SELECT name, data->>'fullName' FROM portal_catalog.records
 WHERE name IN ('project-construction-saas-kit','project-build-e2e-test','project-hmlab-ee20-verify');
SELECT source->>'repository' FROM portal_catalog.saas_package_repositories WHERE package = 'construction';
COMMIT;
SQL
```

The output must show `UPDATE 3`, then `UPDATE 1`, and all four names on `heshammostafa07`. If not,
the transaction rolls back on error; stop and investigate.

**W4. Deploy the new owner values.** Write `$D/owner-values.yaml`, replacing `NEW_ID`:

```yaml
github:
  owner: heshammostafa07
  ownerId: 12446144
  allowedUsers: [heshammostafa07]
  installationId: "NEW_ID"
managedSaasReleases:
  9a9ef4fc-8c76-4473-8fe6-350bd2d7275c:
    repository: heshammostafa07/construction-saas-kit
```

- Use the chart from the `main` commit deployed in P3, exported with `git archive`. Do not use a
  working tree.
- Render with `helm template … -f values-before.yaml -f owner-values.yaml`, and diff the render
  against `helm get manifest`. Expect only:
  - the GitHub environment values;
  - the `MANAGED_SAAS_RELEASES` value;
  - the app checksum.
- Then run:

```bash
$H upgrade platform-setup <chart> -n hmlab-platform --reset-then-reuse-values -f $D/owner-values.yaml --wait --timeout 10m
```

- Never use `--reuse-values`. Afterwards, check that the values diff against `values-before.yaml` is
  exactly the five values above.

**W5. Verify.**
1. `curl -s -o /dev/null -w '%{http_code}' https://<portal>/api/projects` gives 200, and `/github/login`
   gives 303.
2. The new pod's log shows no `GitHub App installation belongs to a different account`.
3. **(owner)** Sign in as `heshammostafa07`. The three projects are listed and Settings opens. Connect
   opens Odoo for each Production.
4. **(owner)** Push a small commit to `heshammostafa07/build-e2e-test` on a Staging branch. The webhook
   is delivered, and the build runs and succeeds.
5. **(owner)** In Store Admin → Updates, the Construction release shows `heshammostafa07/construction-saas-kit`
   and no "release unavailable".
6. `heshammostafa77` signing in is an ordinary user, with no administrator menu.
7. All 15 sites still return 200.

## Rollback

Use this if W5 fails and the cause is not quick to fix.
1. `helm rollback platform-setup <revision before W4> -n hmlab-platform --wait`.
2. Restore the 3 records and the package row from `$D/*.tsv`:
   - put the saved `data` back with a new `revision = nextval(...)`;
   - put the saved `source` back with a new `revision = gen_random_uuid()`.
3. **(owner)** Transfer the three repositories and the App back to `heshammostafa77`, and install the
   App on All repositories there.
4. Deploy the resulting installation ID the same way as on 2026-11-22: `platform-setup` revision 265,
   one-value change.

## After the cutover

- Update the CHECKPOINT: the revision, the new installation ID, the verification results, and close
  the pending item.
- Update the inventory's "At cutover" column with what was done.
- Rebuild any branch that was pushed during the window. Pushes made between W1 and W4 are not
  redelivered.
- Delete `$D` after the rollback window, about one week.
