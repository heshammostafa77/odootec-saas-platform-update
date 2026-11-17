# Handover and installer React synchronization

> **Superseded 2026-11-17.** The installer no longer keeps its own React or portal copy; it
> installs `apps/ui` and `apps/portal` from this repository with Helm (docs/PORTAL-PROVIDERS.md,
> phase 7). This page is kept as history.

2026-11-10. HMLAB and the portable deployment installer remain separate repositories.
Source publication does not deploy either repository.

| Item | Recorded state |
|---|---|
| HMLAB React implementation | `6017ed578aee7158a32e61b6050d9910892966b8` |
| HMLAB live UI | historical release name `platform-ui-preview`, revision 23; `/projects` and `/infrastructure` |
| HMLAB backend | `platform-setup`, revision 108; OAuth/APIs/webhooks/Shell unchanged |
| Installer main | `767d0c09487a007df038ef11b140cc13c81c8a7d` |
| Installer package | `0.4.2-react-preparation` |
| Installer source candidate | `0.4.2-react-preparation.1`, verified from implementation `9d01f2413824ea565d4bb7090f7ed7dfb76978e9` |

The installer preserves its frozen backend and separately pins 61 React source,
configuration and test files with SHA256 provenance. HMLAB live values, generated
assets, npm dependencies, credentials, proprietary source, images and database
backups are excluded. Original frozen terminal assets and licenses stay intact.

Read the installer's [React preparation guide](https://github.com/heshammostafa77/odoo-kubernetes-platform/blob/main/docs/REACT-UI-INSTALLER.md)
and its current checkpoint before using it. `scripts/react_ui.py` verifies/packages
source or prepares a local locked npm build and parameterized Helm chart. Domain,
Gateway, namespace, registry pull Secret reference and installation labels are
selected per target. Default live routes and all cloud execution gates are false.
The new React release is not yet inserted into native pilot bootstrap/activation;
backend/API parity, selected image pulls, TLS/network and provider acceptance are
still required before any cloud activation. Existing cloud unsupported-operation
safety responses must not be bypassed to make a button work.

Evidence: 453 installer checks and all 67 actual UI tests pass. Both UI chart modes
(5 non-Secret objects each) and 8 existing workload profiles (72 objects) pass
local locked schemas. The source candidate was created and verified locally.
No cloud discovery/resources, DNS changes, deployment or image/data transfers ran
for this synchronization. Generated artifacts remain ignored on this laptop.

## Continuing from either laptop

1. Pull both repositories fast-forward while their work trees are clean.
2. Read each repository's own AGENTS.md and CHECKPOINT.md; the cloud installer must
   not be run against HMLAB as a disposable cluster.
3. For HMLAB UI changes, preserve live.enabled/live.serve in the installed UI
   release. The existing cutover rollback is documented in HANDOVER.md.
4. Refresh the separate installer React pin deliberately when implementation
   changes; never overwrite vendor/hmlab or copy installed HMLAB identity/values.
5. Run each repository's checks, commit and push before switching laptops.

Next HMLAB work: signed-in live acceptance, then administrator Subscriptions when
requested. Next installer work: only an explicitly requested offline integration
task, or wait for the user's DigitalOcean decision. Cloud creation/deployment stays
disabled. Neither Git publication nor a static UI build authorizes activation.
