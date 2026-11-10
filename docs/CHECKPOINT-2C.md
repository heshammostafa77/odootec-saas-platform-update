# 2C — secure fresh credential workflow (offline)

scripts/credentials.py prepares typed Secret payloads only in memory. Its CLI
has no credential value flags, environment import or secret-file/output-bundle
option. Input requires a real terminal and no-echo getpass; unavailable secure
input aborts instead of echoing. Fresh bootstrap/Connect keys use cryptographic
randomness. GitHub PEM input uses hidden lines; OpenSSL checks the key via stdin
and suppresses parser output. No key enters argv, logs or a temporary file.
The CLI returns names/actions/key names with REDACTED values, never the payload.
No live Kubernetes client or apply path exists.

Explicit allowed keys and namespace sets cover bootstrap, Connect, fresh GitHub
App, registry pull auth, backup and DNS. Registry auth is bound to the configured
host. Replication copies only those keys into the two selected namespaces where
needed. An existing Secret must have the exact name/namespace, installation label,
UID/resourceVersion, type and key set. Existing owned bytes/UID are preserved;
missing replicas reuse those same bytes. Different replica credentials, foreign
ownership, deleting/missing identity, extra keys or implicit rotation stop for
review. No raw values or password hashes enter a journal or plan.

A future approved transport must request the private payload boundary explicitly;
ordinary repr/redacted output cannot expose it. Python strings can remain in
process memory; no guaranteed erasure, encrypted storage or secure OS vault is
claimed. Config examples/Helm templates still contain Secret references only.
Fresh cloud GitHub identities are supplied by the operator, never copied from
HMLAB. The public App/installation setup remains later portal work.

Regression tests cover no-echo failures, generated keys/redaction, real local RSA
parsing through stdin, owned identity preservation, exact-key replication,
conflicting replicas/rotation, namespace/registry scope and malformed inputs.
Only synthetic values and ephemeral in-memory test keys were used. No real
credentials were collected, saved, replicated or applied; no permissions changed.

Next: 2D dependency-ordered DNS/TLS/network rendering, then 2E–2F and Task 3.
Cloud creation, live deployment and existing-data export remain disabled.
