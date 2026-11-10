# Project collaborators and separate GitHub sign-in

The user approved Admin and Developer roles and explicitly chose **Hide Production
entirely** for Developers. A separate OAuth application handles public-identity
sign-in; the existing repository/build GitHub App remains private and unchanged.

## Permissions

| Capability within an assigned project | Admin | Developer |
| --- | --- | --- |
| Staging History, Builds, Status, Monitor and Odoo Logs | Yes | Yes |
| Staging Odoo Connect and interactive Shell | Yes | Yes |
| Production visibility, data, builds, Connect and Shell | Yes | Hidden/denied |
| Development branches | Yes | Hidden/denied |
| Project/branch settings and collaborator management | Yes | No |
| Staging creation, code promotion, build retry | Yes | No |
| Backups, downloads and imports | Yes | No |
| Delete project, branches or Staging environments | Yes | No |

Admins are project-scoped. Creating projects, listing installation repositories,
platform setup, Infrastructure Monitoring and subscription administration remain
restricted to the existing platform owner. The owner always retains full access
and cannot be removed through Collaborators. GitHub repository write access is
separate: this feature does not invite repository collaborators or alter GitHub
repository permissions. A user who independently has GitHub write access can still
push/merge/delete branches on GitHub; webhook processing follows the existing
pipeline and branch-deletion policy. Portal roles cannot restrict GitHub itself.

Staging contains a neutralized copy of Production data. Developer Staging access
therefore includes that copied data, despite hiding the running Production
environment. Shell and Connect allow changes inside Staging. Database masking is
not implemented by this change.

## Administrator workflow

Open a project, choose the upper **Project Settings** tab, then **Collaborators**.
Type at least three username characters. Select a GitHub match, review the role
matrix, and save. Change roles using the dropdown; removal uses a confirmation
dialog. No actual users are added by rollout or by the automated tests.

Accounts are verified against GitHub and grants bind the immutable numeric user
ID, not a reusable username. Names/avatars/profile links are public metadata.
Grant changes use the project ConfigMap resourceVersion; concurrent/stale edits
are rejected rather than overwriting another administrator. No OAuth tokens are
persisted. Existing owner login cookies remain valid; new OAuth sessions also
include the GitHub numeric user ID. Collaborators sign in normally through GitHub;
authentication alone does not grant project access.

Every request rechecks the project's current grants. Developer catalogues are
constructed from an explicit field allowlist and Staging records. Production
branches/hosts/revisions/settings/builds are omitted, not just hidden by CSS.
Direct Production API requests, guessed build IDs, downloads, Connect and Shell
connections are denied. Developer service Status queries only Staging readiness.
Open Shell sessions recheck authorization every 15 seconds and close on revocation
or role changes that no longer authorize that environment. UI catalogues refresh
within 15 seconds; role changes remount the workspace and discard cached views.
Already downloaded information cannot be recalled. Search is debounced, bounded,
cached for one minute and limited to 20 uncached searches/minute per portal process.

## Identity-only OAuth application

Registered under heshammostafa77: **HMLAB Portal Sign-in**.
Settings: https://github.com/settings/applications/4009353
Homepage: https://portal.cloud.odootec.com
Exact callback: https://portal.cloud.odootec.com/github/callback
No wildcard redirect, device flow or repository scope is requested.

The owner creates the client secret in GitHub and runs this helper in an
interactive macOS Terminal (or Git Bash/Python terminal on another authorized
laptop with its own SSH access):

```sh
python3 scripts/configure-github-login.py
```

It prompts for Client ID and then a hidden secret. Neither goes into Git or a
command-line argument. The Secret is applied directly over SSH to
hmlab-platform/portal-github-login after verifying the existing cluster context.
The helper does not deploy anything. Never paste the secret into chat or commit
it. Keep the GitHub secret screen closed after configuration.

Activate intentionally with the backend chart value:

```yaml
github:
  login:
    existingSecret: portal-github-login
```

Secret keys are client-id and client-secret. They populate
GITHUB_LOGIN_CLIENT_ID/GITHUB_LOGIN_CLIENT_SECRET for authentication only. Existing
GITHUB_APP_ID/GITHUB_PRIVATE_KEY/webhook credentials and installation ID remain
unchanged for repository operations. Public username lookup currently uses the
existing installation's API token and requires no new repository permission.
OAuth sign-in uses its separate Client ID/secret, PKCE, signed expiring state and
an exact callback; no additional scopes are requested. The user access token is
used only to read /user and then discarded. A user's profile does not itself grant
portal access: callback admission requires the owner or a matching project grant.

Without github.login.existingSecret, existing owner login through the private App
continues. Do not claim external collaborator sign-in is activated until the new
Secret is present, the value is deployed and the separate OAuth flow is tested.

GitHub references:
- https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
- https://docs.github.com/en/rest/search/search

## Verification and portability

Synthetic backend tests cover role/ID binding, OAuth callback admission, catalogue
redaction, all administrative denies, cross-project and guessed build-ID checks,
Staging-only status, Shell admission, concurrent edits, role changes and revocation.
UI tests cover safe profiles, role parsing and single-attempt compare-and-swap
mutations. Browser checks use synthetic Admin/Developer data, never real grants.

Deployment must preserve installed Helm values, existing installation ID and all
build/backup/maintenance/rollback gates. Package project-access.mjs in the backend
ConfigMap. Retain compressed terminal assets. Do not create cloud resources.

The separate installer repo remains at its reviewed frozen backend/UI source pins;
this security change needs a deliberate matching backend/UI port before enabling
collaborators in the future cloud installer. Do not copy only the new UI into an
older backend and assume its authorization is enforced.

## Verified HMLAB deployment (2026-11-10)

Source implementation 7ddec57; backend Helm revision 109; live UI revision 24.
The owner configured portal-github-login and its reference is active. Chrome
completed the separate public-data-only OAuth sign-in and reached /projects.
Live search for a public GitHub username returned a match and the role dialog;
Cancel was used, and all five project records still contain zero collaborators.
No real Developer account was granted or impersonated. Developer authorization,
revocation and project isolation use synthetic tests and a synthetic browser
fixture; acceptance with the first explicitly authorized real account is next.

All 215 tests, TypeScript/Vite, repository guard, Helm lint and HTTPS assets pass.
The 32 unrelated Deployment UIDs/specs remain identical; 8 Odoo pods and 8 CNPG
clusters are healthy. Most recent Odoo pod creation predates this portal update.
The registry remains revision 3 and GitHub installation remains 178586792.

If rollback is necessary, inspect the current revisions first. The pre-feature
HMLAB releases are backend 108 and UI 23. Roll back both deliberately with Helm,
preserving the running databases, project ConfigMaps and Secret. The older
backend rejects non-owner collaborators rather than granting broader access.
Do not remove or rotate the existing build App credentials to roll back login.
