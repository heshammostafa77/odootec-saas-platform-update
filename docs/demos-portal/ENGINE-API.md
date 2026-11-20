# Demo engine internal API (contract)

The Demos portal (`apps/demos`) calls the demo engine (`demos-engine`, a second install
of `apps/portal/chart`) only inside the cluster:

- **Base URL:** `http://demos-engine-internal.demos-engine.svc:8081`.
- **Authentication:** every request sends `Authorization: Bearer <token>`. The token
  is the `token` key of Secret `demos-provider`, mounted in both namespaces.
- **Bodies:** JSON, at most 16 KiB.
- **Errors:** `{ "error": "<message for the administrator>" }` with status 4xx or 503.
- **Rejected token:** answered with 403.

The engine reuses the portal's existing managed-SaaS API, which the Store uses today
(`apps/portal/chart/app/managed-saas.mjs`). The routes marked **new** are added in the
engine PR and exist only when the engine runs in demo mode (`demos.enabled: true`).

## Templates

A template is identified by a slug `id` (`^[a-z][a-z0-9-]{1,30}$`, for example `hr`,
`construction`, `property`, `fund`).

| Method and path | Purpose |
| --- | --- |
| `GET /api/internal/managed-saas/packages` **new** | List templates and the Odoo releases the engine can run. |
| `PATCH /api/internal/managed-saas/packages?package=<id>` **new** | Add a template, or change its name, source or pin. |
| `GET /api/internal/managed-saas/packages/commits?repository=<owner/name>&ref=<branch or sha>&page=<n>` **new** | List commits for the pin picker. |
| `GET /api/internal/managed-saas/source?package=<id>` | Get the `template` reference that a new demo must send (the pinned commit). |

### List templates

`GET /api/internal/managed-saas/packages` returns:

```json
{
  "packages": [
    { "id": "hr", "name": "HR Demo", "disabled": false,
      "source": { "repository": "owner/hr-demo-kit", "repositoryId": "123", "ref": "main",
                  "revision": "<40-hex pinned commit>", "odooRelease": "19-enterprise",
                  "image": "registry…@sha256:…" },
      "revision": "<uuid, optimistic lock>" }
  ],
  "releases": [ { "id": "19-enterprise", "version": "19.0", "edition": "enterprise" } ]
}
```

### Add or change a template

`PATCH /api/internal/managed-saas/packages?package=<id>` takes this body:

```json
{ "name": "HR Demo", "disabled": false,
  "source": { "repository": "owner/name", "ref": "main", "commitSha": "<optional 40-hex>", "odooRelease": "19-enterprise" },
  "revision": "<uuid from GET, or null when adding>" }
```

- `source: null` unmaps a template.
- The engine resolves `ref` (or `commitSha`) to a commit through the **OdooTec Demos**
  GitHub App. It checks that `initial_database/__manifest__.py` exists at that commit.
- **Responses:**
  - `200 {"saved": true}`;
  - `409` when the revision changed;
  - `422` when the input is invalid, or the repository or module is unavailable.

### List commits

`GET /api/internal/managed-saas/packages/commits` returns
`{ "commits": [ { "sha", "message", "author", "date" } ], "next": <page or null> }`.

## Demos

A demo is identified by the UUID `id` that the Demos portal generates. The engine's
instance path uses `managed-<id>`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/internal/managed-saas/address?name=<label>` | Check an address label. Returns `{ "available": true }`. |
| `POST /api/internal/managed-saas` | Create a demo. |
| `GET /api/internal/managed-saas/managed-<id>` | Status. |
| `GET /api/internal/managed-saas/managed-<id>/details` | Status, plus monitoring and availability when ready. |
| `GET /api/internal/managed-saas/managed-<id>/logs` | Recent Odoo log lines, for "recent errors" on All demos. |
| `POST /api/internal/managed-saas/managed-<id>/access` | Odoo administrator login: `{ "login", "password" }`. |
| `POST /api/internal/managed-saas/managed-<id>/password` | Give the demo's Odoo login a new random password. |
| `POST /api/internal/managed-saas/managed-<id>/lifecycle` | Stop or start: `{ "action": "suspend" }` or `{ "action": "resume" }`. |
| `POST /api/internal/managed-saas/managed-<id>/remove` **new** | Delete the demo. |
| `POST /api/internal/managed-saas/packages/test` **new** | Create a throwaway test demo from a candidate commit. |

### Address check

The label must match `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$`, must not start with `saas-`
or `xn--`, and must not be a reserved name.

### Create a demo

`POST /api/internal/managed-saas` takes the header `Idempotency-Key: <id>` and this body:

```json
{ "id": "<uuid>", "template": "<value from /source>", "company": "Prospect name",
  "customerEmail": "consultant@odootec.com", "term": 1, "seats": 1, "odooSubdomain": "label" }
```

- **Response:** `202 { "id": "managed-<id>", "status": "queued", "host": "label.demos.dev.odootec.com" }`.
- **Same request again:** returns the same answer.
- **Errors:**
  - `409` when the address is taken, or the same id was sent with different input;
  - `422` when the template is not pinned.
- **The company name** becomes the Odoo company name. The login is `customerEmail`.
- **Engine expiry:** `term` is 1 month, so the engine's own expiry never comes before
  the Demos portal's, which deletes demos sooner.
- **What the engine does in demo mode:**
  - It builds from the template repository at the pinned commit, read-only.
  - It creates no GitHub repository.
  - It neutralizes the database after seeding, so outgoing mail is disabled.
  - It takes no scheduled backups.

### Status

`GET /api/internal/managed-saas/managed-<id>` returns
`{ "id", "status": "queued" | "provisioning" | "ready" | "failed", "host" }`.

- An unknown or removed demo returns `404`.
- Provisioning that is still not ready after 15 minutes becomes `failed`.
- A `failed` answer may also carry `error`: one line, at most 600 characters, with lines that
  look like secrets removed. For a failed first build it is the build's reason, usually the
  Odoo module error. The Demos portal shows it to the consultant and in Admin → Demos.

### Lifecycle

A stopped demo keeps its database. Its address shows the subscription page until it is
started again.

### Remove a demo

`POST /api/internal/managed-saas/managed-<id>/remove` takes
`{ "confirmation": "<host>" }`.

- **Response:** `202 { "phase": "removing" }`, then `404` from status once everything is
  gone.
- **What is deleted:** workload, database, volumes, route and Secrets. There is no final
  backup, and the template repository is never changed or archived.
- **Failed demos:** removing a demo that failed during provisioning is also allowed.

### Test demo

`POST /api/internal/managed-saas/packages/test` creates a throwaway demo from a
candidate commit without pinning it. It takes the header `Idempotency-Key: <id>` and
this body:

```json
{ "id": "<uuid>", "package": "hr",
  "source": { "repository": "owner/name", "ref": "main", "commitSha": "<optional>", "odooRelease": "19-enterprise" },
  "company": "Template test", "customerEmail": "hmr@odootec.com", "odooSubdomain": "test-hr-1a2b" }
```

It answers like **Create a demo**. The Demos portal removes the test demo after one day.

## Capacity

- **Running cap:** when the engine's cap (`demos.maxRunning`) is reached, create returns
  `409 { "error": "The demo capacity is full. Try again later." }`.
- **Storage:** when local storage is short, the demo stays `queued` and is retried.
- **Expected handling:** the Demos portal enforces its own per-consultant limits and the
  same cap before calling. It treats these engine answers as the final word.

### Template pickers (demo engine only)

- `GET /api/internal/managed-saas/packages/repositories` returns `{ "accounts", "repositories": [{ "account",
  "accountType", "repository", "private", "defaultBranch" }] }`. It lists every repository the
  "OdooTec Demos" App can read on each allowed account (`github.demos.accounts`), skipping archived ones.
- `GET /api/internal/managed-saas/packages/branches?repository=owner/name` returns
  `{ "repository", "defaultBranch", "branches" }`, with the default branch first.
- A template repository owned by another allowed account is read with that account's installation
  of the same App. Accounts that are not listed are refused even if they install the App.
