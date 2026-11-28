# SFTP gateway and deferred units security audit, run 7, 2026-11-28 (quick, scoped)

Internal record. Not for customers as written. Earlier runs: portal [1](AUDIT-2026-11-28-PORTAL-QUICK.md),
[2](AUDIT-2026-11-28-PORTAL-RUN2.md), [3](AUDIT-2026-11-28-PORTAL-RUN3.md), [4](AUDIT-2026-11-28-PORTAL-RUN4.md),
[6](AUDIT-2026-11-28-PORTAL-RUN6.md); Store and Demos [5](AUDIT-2026-11-28-STORE-RUN5.md).

**Method.** Cloudflare's `security-audit` skill (commit `c1c8a8c`), `quick` profile, at `6b7098b`, after the run 5 and
6 fixes were deployed (portal 332, Store 83, Demos 16, Demos Engine 30). Scope: the SFTP gateway (`apps/sftp-gateway`,
its chart and the portal client `import-sftp.mjs`), new to the audits, and the five units the run 5 critic deferred.
5 hunters and 1 coverage critic (Sonnet), 6 agent runs. Agents read source only; the parent re-read the lead and the
deployment design read-only. The skill's separate re-verification agents (phase 5) were not used, as in runs 5 and 6.
Run files: `~/security-audit-skill/odootec-saas-platform/run-7/` on `k8s-cp01`. Ledger (68 units) and findings
validators pass. The live gateway image dates from 2026-11-16, and its source has not changed since.

## Result

**The SFTP gateway holds.**
- SSH authentication binds the username, the lease's Ed25519 key (signature over the session) and an approved source
  address, with one connection per lease.
- The only path is `/backup.zip`, written append-only up to the lease size. Every other SFTP operation and channel
  (shell, exec, forwarding) is refused.
- The internal API needs the bearer token and validates every lease field. Seal, the single-reader download and
  cancel act only on the addressed upload.
- The portal client pins the gateway's CA and takes the lease parameters from the project policy, not from the
  uploader.
- The chart exposes the SSH port only to approved sources and the API only to the portal pods, with no egress.
- The FortiGate port-forward keeps the real source address (source NAT off), so per-upload IP lists work.

**Run 5's deferred units hold.**
- The portal stores the Store-supplied company and order fields only as data, never in names, labels, commands, SQL
  or mail.
- Demos mail, limits, CSRF and cookies are as sound as the Store's.
- Demo instances cannot reach the engine, the Demos portal, other demos, the Kubernetes API, metadata or the object
  store.

**One lead (`needs_validation`):** unauthenticated SSH connections can hold all 32 gateway client slots
(`sftp-gateway:preauth-ssh-clients-slot-held-after-half-close`). A slot is freed only when the socket closes. The
10-second login deadline calls `ssh2`'s `end()`, which in 1.17.0 is only a half-close, and there is no idle timeout.
A peer that connects and stays silent could therefore block every upload until the pod restarts. On HMLAB only the
approved uploader address can reach the port, so the practical risk is low. Proving it needs a local fixture (not run).

## Proposed fix (needs owner approval)

In `server.mjs`, use `client.destroy()` instead of `end()` in the login deadline, in `disconnect()` and in the sweep,
and free the slot when the deadline fires. Add a per-address pre-auth cap. Test: 33 silent sockets, then a valid
upload still authenticates.

## Hardening (full list in the run report)

- Wrap the gateway's 1-second sweep per lease in try/catch, so one corrupt `lease.json` cannot crash-loop the process.
  Also sweep folders whose `lease.json` is gone.
- Demos sign-up: cap verify emails per address (one pending request per email, or a per-hour dedupe). Today one
  address can send about 720 a hour to a colleague.
- Demos Engine: set `scopedJobDatabaseEgress: true`. Build pods can currently reach every demo database port, and only
  the databases' own policies stop them.
- Portal: also reject control characters in the Store-supplied company name.
- SFTP chart: refuse broad CIDRs (for example `0.0.0.0/1`), not only `0.0.0.0/0`, and check that the capacity fits
  the volume.
