# Old primary hangs in Terminating after a failover (CNPG 1.30.1, Barman plugin)

Investigated on 2026-11-22 in a throwaway namespace (`bh-sandbox`, now deleted). No customer
tenant or platform database was touched.

## Symptom

When the primary Pod of a cluster that uses `plugin-barman-cloud` is deleted, the replica is
promoted within seconds and clients keep working. The old Pod, however, stays `1/2 Terminating`
until the kubelet kills it at `terminationGracePeriodSeconds`, which CNPG sets to `stopDelay`
(default and HMLAB value: 1800 s). During that time the cluster runs with one instance and no
standby, and any rolling operation (node drain, upgrade) waits for it.

It reproduced on every attempt (3 of 3, plus 2 on 2026-11-21). It affects `platform-db`,
`odootec-store-db`, `odootec-demos-db` and `demos-engine-catalog` on HMLAB and the platform and
Store databases on DigitalOcean (same CNPG 1.30.1 and plugin 0.15.1). Tenant databases have no
plugin and are not affected.

## Cause

From the instance manager's log and a goroutine dump (SIGQUIT to PID 1 of the `postgres`
container, with a finalizer holding the Pod so the log survived):

1. The Pod deletion sends SIGTERM. The lifecycle manager starts the smart shutdown, and
   PostgreSQL is down cleanly within 3 s. The Barman sidecar archives the last WAL file.
2. At the same moment the instance reconciler sees the new primary and logs "This is the former
   primary instance. Shutting it down to allow it to be demoted to a replica." It calls
   `Instance.RequestFastImmediateShutdown()`, an **unbuffered channel send**
   (`internal/management/controller/instance_controller.go:681`, `pkg/management/postgres/instance.go:1485`).
   The lifecycle manager is already shutting down and never receives it, so the reconciler blocks
   forever.
3. After 30 s the controller-runtime manager gives up: "failed waiting for all runnables to end
   within grace period of 30s".
4. `Reconcile` never returned, so its deferred `pluginClient.Close()` never ran. On exit,
   `runSubCommand` calls `pluginRepository.Close()`, which waits on a `sync.WaitGroup` for every
   plugin connection to be released (goroutine 1 in the dump). It never is, so the process never
   exits.

Without plugins, step 4 has nothing to wait for and the process exits after the 30 s grace, which is
why project clusters rejoin within a minute.

The same function already has a non-blocking path, `TryRequestImmediateShutdown()`, for an
unreachable old primary (#11347). The reachable path still blocks. As of 2026-11-22 upstream `main`
has the same code, and there is no matching issue.

## Mitigation (our side)

A shorter `stopDelay` caps the hang. With `stopDelay: 120` and `smartShutdownTimeout: 60` the old
primary was gone after 124 s and both instances were healthy after 137 s, with archiving on.

`stopDelay` must leave room for the smart shutdown, the shutdown checkpoint and the archiving of the
last WAL file. These databases are small: the clean shutdown took 3 s, and the earlier
`platform-db` restart was bounded by the 180 s `smartShutdownTimeout`. Changing `stopDelay` on a
running Cluster restarts its Pods (it changes the Pod grace period), so it needs a planned rollout.

**Applied 2026-11-22** (#356): `stopDelay: 300`, `smartShutdownTimeout: 30` on the four HMLAB
platform databases, the portal chart's new-cluster default and the DigitalOcean installer.

## Upstream report

**Filed 2026-11-22:** [cloudnative-pg/cloudnative-pg#11982](https://github.com/cloudnative-pg/cloudnative-pg/issues/11982).
The blocking send is unchanged in v1.30.2 and on `main` (e9eec0d). The filed text uses verbatim
log and goroutine-dump excerpts with sandbox names removed. When a fix ships, upgrade CNPG and
consider returning `stopDelay` to a longer value. The original draft follows.

> **Title:** Former primary never exits after failover when a plugin is enabled (blocking
> `RequestFastImmediateShutdown` during SIGTERM shutdown)
>
> CNPG 1.30.1, plugin-barman-cloud 0.15.1, Kubernetes 1.37.2. Deleting the primary Pod: the
> lifecycle manager handles SIGTERM, PostgreSQL stops, and concurrently `reconcileOldPrimary` calls
> `RequestFastImmediateShutdown()`, which blocks on the unbuffered `instanceCommandChan` because
> nobody receives anymore. The manager logs "failed waiting for all runnables to end within grace
> period of 30s", then `runSubCommand`'s deferred `pluginRepository.Close()` waits forever for the
> plugin client that the blocked `Reconcile` still holds. The Pod stays Terminating until
> `stopDelay`. Goroutine dump: goroutine 1 in `repository.(*data).Close` → `sync.WaitGroup.Wait`,
> and a reconciler goroutine in `chansend` from `instance_controller.go:681`. A fix could use the
> non-blocking `TryRequestImmediateShutdown`-style send (or select on `ctx.Done()`) for the
> reachable path, as #11347 did for the unreachable one.
