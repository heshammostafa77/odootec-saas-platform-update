# Branch versions and progress indicators

The branch sidebar shows its Odoo version, a status indicator, and the complete
branch/status description for assistive technology. Hover the dot for its status.
Long names truncate while versions and indicators remain aligned on the right.

| Indicator | Meaning |
|---|---|
| Green dot | Deployment ready, or Development checks passed for the current commit |
| Rotating amber ring | Instance creation, queued/running checks, rollout or recovery in progress |
| Red dot | Latest build failed/rolled back, recovery required, or deployment unavailable |
| Hollow grey dot | No retained current build, not deployed, or suspended |

Development checks are matched to the current Git head and do not imply a
persistent deployment. If a new build fails while the previous deployment stays
ready, its tooltip says so. Older failures do not override a newer passing retry.
Build status refreshes on all branch views, and Development branch heads refresh
periodically so an old commit does not keep a stale success indicator.

Commit history shows a rotating ring beside changing phase text: Build queued,
Running checks, Taking backup, Updating modules, Starting instance, and recovery
steps. Database readiness waiting shows Creating instance. The ring stops on
success, failure, rollback, supersession or recovery-required states. Status text
continues to open the associated build logs. Development and Staging builds for
the same branch are kept separate when choosing the commit's status.

Animations honor the system reduced-motion preference. In-browser preview
confirmed both rings use an infinite 0.85-second animation. Portal visual checks
confirmed version labels, ready/idle states and aligned status dots without
starting a customer build solely to demonstrate progress.

Deployed as portal revision 96, chart source `722d9af5fb01`. Validation: 60 Node
tests, 23 Python tests, repository guard, Helm lint and browser JavaScript syntax.
