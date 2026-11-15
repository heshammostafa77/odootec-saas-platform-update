# 2E — resumable offline installer engine (2026-11-10)

`scripts/install_engine.py` executes the actual ordered 2D object graph ONLY through
an explicit in-memory SimulationClient. There is no live API client, shell apply,
DNS writer or provider transport. `execute_live` always refuses. A caller cannot
enable production by changing a plan flag or supplying another client class.

The metadata-only journal binds context, cluster UID, installation, exact reviewed
plan SHA and config/policy/artifact hashes. Local OS locking (POSIX flock or Windows
msvcrt), atomic 0600 file replacement, fsync and revision CAS protect local saves.
This is not distributed coordination or a tamper-proof/encrypted journal. Keep it
under ignored state/, never in Git. Python/OS process memory is not a secret vault.

Each create/update intent is saved before the fake API write. UID/RV preconditions
and operation markers recover lost responses without duplicate writes. All saved
inventory is rechecked on resume, including resources omitted by a later plan;
omission never authorizes deletion. Existing resources need exact reviewed UID/RV
observations or prior receipts plus matching installation ownership. Replacement,
foreign ownership, deleting objects, stale observations and unsupported kinds stop.
No PV, PVC, VolumeAttachment or Secret body writes are supported. Stateful bootstrap
ConfigMaps are initial-only and preserve installed reservation content/identity,
even when interrupted during a no-op. Completed runs are read-only no-ops.

Updates require a completed prior attempt and an exact newly reviewed plan hash.
Database image/bootstrap/storage changes and replica reductions, CRD/Job/Pod
immutable changes, StatefulSet claim changes, Service identity, binding roleRef,
GatewayClass/controller changes and backup destination/credential-reference changes
are refused. Other reviewed updates remain simulated; real server-side admission,
patch semantics, hooks, defaults and immutable fields need the future adapter.

Readiness is never inferred from object creation: explicit fake evidence binds the
step hash, target cluster, attempt, current resource UID/RVs and Secret metadata.
Persisted deadlines cannot be extended by restarting. Timeout pauses without
resource cleanup or automatic recovery unlock. Secret handling consumes metadata
receipts only; the 2C secure transport remains separate and has no live writer.

Evidence: 14 engine tests cover interruption before/after write, lost create/update
responses, restart, repeat/no-op/update, initial-state preservation, foreign/replaced/
stale identities, review/target binding, deadlines, local locking/CAS and Secret
rotation. The complete locked 2D render also ran through all 16 steps/269 fake
objects; repeating it made zero writes. Full scripts/check.py passed. None of this
certifies live readiness, physical fencing, real Secret transport or cloud behavior.

Next: 2F explicitly disposable smoke-test plans and simulated bounded cleanup.
Cloud creation and live deployment remain disabled.
