# Content-Security-Policy (security finding L1)

| Surface | Policy | Where |
| --- | --- | --- |
| Portal HTML (`/`, `/login`, `/setup`, `/subscriptions`) | enforced; inline scripts allowed only by SHA-256 | `apps/portal/chart/app/csp.mjs`, chart `contentSecurityPolicy` |
| Portal Connect hand-off | its own nonce policy (unchanged) | `github.mjs` |
| React UI (`/projects`, `/infrastructure`, `/ui-preview/`) | enforced, `script-src 'self'` (unchanged) | `apps/ui/server.mjs` |
| Store | enforced at the gateway (was report-only) | Store chart `csp` |

The portal computes the inline-script hashes at startup from the exact pages it serves, so
editing a page updates its policy. Inline event handlers (`onclick=`) are not allowed;
`tests/csp.test.mjs` fails if one is added.

Both apps count browser violation reports at `/__csp-report` and log only aggregate counts:
`portal.csp.violation` in the portal log, `store.csp.violation` in the Store web log, keyed
`<enforce|report>:<directive>`.

## Rollout (HMLAB)

1. Portal upgrade (default `contentSecurityPolicy: enforce`). Check the header on `/login`, sign in,
   and use Setup and Subscriptions.
2. Store upgrade with `--set csp=enforce`. Sign in as a customer and as the admin, place a test
   order, and check the account page.
3. Check both logs for `csp.violation` after browsing.

## Rollback

Set the mode to `report-only` (portal `contentSecurityPolicy`, Store `csp`) and upgrade. The pages keep
working and violations are still counted.
