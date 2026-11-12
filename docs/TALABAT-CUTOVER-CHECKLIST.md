# Talabat hostname cutover and rollback

This checklist describes the earlier migration rehearsal. For the current
Talabat workspace, see the [repository cutover](CHECKPOINT.md#construction-kit-repository-cutover)
and [subscription recovery](CHECKPOINT.md#saas-subscription-list-recovery).
The original pilot has since been retired.

The active Store order links directly to the managed PRD at
`saas-786e8cecf4254b169051a3f96.dev.odootec.com`. The current hostname and
routes passed live checks. The original pilot cannot serve as a rollback
target. For a future branded hostname, the operator must choose the name and
DNS/TLS configuration, agree on a maintenance window and retain the current
working hostname, routes and Store binding as the rollback target. Verify
the active tenant's backup and an isolated restore before scheduling the
change. See the [overnight verification](CHECKPOINT.md#overnight-verification-for-the-replacement-talabat-tenant).

The [migration checkpoint](CHECKPOINT.md#talabat-managed-project-migration-rehearsal)
records the verified rehearsal. The original pilot still serves the customer
hostname in that checkpoint. Managed PRD and `STG-rehearsal` use their own
databases and rehearsal hostnames. The Construction Kit template is a separate
project. The existing SaaS workspace link is catalog-only and the Store order
still resolves through its legacy provider.

## Before scheduling

- Record the exact customer hostname, the pilot and managed PRD route and
  Deployment UIDs, the Store order ID, and the immutable managed project UID.
  Save the route and catalog settings needed to switch back. Check that the
  existing TLS certificate covers the exact hostname. Its label exceeds the
  project rename form limit.
- Verify current worker headroom, both PostgreSQL instances and the latest
  successful managed PRD backup in RustFS. The rehearsal proved a manual
  backup. Record the scheduled backup job and its stored artifact when they
  can be verified.
- Agree on the maintenance window and who can reopen customer writes. Decide
  how the Store order will resolve the managed runtime and how the customer
  will recover access through the Store. Record the mail configuration and
  Enterprise registration plan separately from the hostname change.

## During the maintenance window

1. Pause customer writes and scheduled actions on the pilot. Take a final
   database backup, verify its checksum, and restore it into an isolated
   database. Verify a known record and the bytes of a known attachment.
2. Restore the verified backup to managed PRD using the existing import safety
   backup and rollback flow. Validate Budget Management, customer login,
   attachment access, and the production mail configuration. Confirm the
   staging database stays neutralized and isolated.
3. Transfer the exact customer hostname to the managed PRD route. Coordinate
   the route, canonical hostname, and Connect target. While customer writes
   are paused, verify public TLS, HTTPS login, authenticated Connect, and the
   Store access flow. Verify that each path reaches the managed PRD database.
4. After validation, update the Store runtime binding and recheck customer
   access from the Store. Reopen customer writes after acceptance. Retain the
   original pilot and backup for the agreed rollback window.

## Rollback

- Before writes reopen, restore the pilot route, canonical/Connect settings,
  and Store runtime binding as a unit. Verify HTTPS, customer access and the
  original database, then reopen writes on the pilot.
- After writes reopen, freeze both sides and preserve any writes accepted by
  managed PRD before moving traffic. Take a verified backup and reconcile
  changes or restore the current managed database to the approved recovery
  target. Reopen writes only after the operator verifies the recovered data.
