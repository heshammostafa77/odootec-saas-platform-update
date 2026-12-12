# Disposable expiry lab on VM100

These files deploy a separate expiry fixture on VM 100. Run the bootstrap from an authorized guest shell when guest administration is available. It creates resources only in the new `demos-expiry` namespace. It uses the already-running Kubernetes cluster and creates its own PostgreSQL server and database.

Use a trusted root shell on the single-node demos-dotnet-pilot guest with the standard K3s kubeconfig pointing at https://127.0.0.1:6443. Confirm sufficient spare capacity, K3s NetworkPolicy enforcement, CoreDNS, local-path storage (2 GiB), OpenSSL and writable /run. Stop if those conditions or the expected target cannot be confirmed. The script refuses remote endpoints and pre-existing lab namespaces.

Build the two expiry image archives using the pinned base images.

```sh
sh experiments/demos-dotnet/kubernetes/expiry/build-expiry-images.sh /tmp/demos-expiry-images
```

Provide the images through the lab's offline media workflow and import them into the guest's K3s `k8s.io` containerd namespace. The bootstrap checks tag presence.

- `localhost/demos-pilot-postgres:17.12-v1` supplies the original PostgreSQL binaries. The lab creates a fresh PVC and database named `demos_expiry`.
- `localhost/demos-pilot-dotnet:expiry-v1` contains the expiry-enabled publish output at `/pilot/Demos.Pilot.dll` for migration, API and worker.
- `localhost/demos-pilot-expiry-engine:v1` contains Node and `/pilot/expiry-fixture.mjs`. Synthetic files live in the pod's ephemeral /tmp. A replacement pod loses that state, so discard the run if the fixture restarts.

From this directory in the guest, run `sh ./deploy-offline` once. It creates the restricted namespace and policies first, generates the lab credentials in the guest, waits for PostgreSQL and the fixture, runs migration and then starts both .NET deployments. Only the worker can contact the fixture. The API has no ingress allowance. No workload receives a Kubernetes service account token. Keep the local fixture override unset.

Rollout success alone does not prove expiry. For a separate authorized synthetic test, use guest-only loopback forwarding in a second guest shell.

```sh
/usr/local/bin/k3s kubectl --kubeconfig /etc/rancher/k3s/k3s.yaml -n demos-expiry port-forward --address 127.0.0.1 service/demos-api 18080:8080
```

Check `http://127.0.0.1:18080/healthz` in the guest. Use only disposable fixture orders and check the lab database and synthetic artifacts independently. Stop forwarding with Ctrl-C. Never point this worker at a live engine or an existing pilot database.

On failure, inspect only events and pod status in `demos-expiry`. Do not print the Secret. The bootstrap leaves partial resources in place. After confirming ownership and authorization to discard all lab data, delete only the `demos-expiry` namespace on the same verified guest and confirm the lab PVC and its backing volume are gone before a fresh run.

## Local integration test

```sh
sh experiments/demos-dotnet/kubernetes/expiry/verify-expiry.sh experiments/demos-dotnet/Demos.Pilot.csproj
```

Run with the .NET 10 SDK, Node.js, and PostgreSQL command line tools. The
test starts a disposable PostgreSQL cluster in a private Unix socket directory
and binds its API and fake engine only to local loopback. The fake engine creates
a synthetic database file and a synthetic attachment. It deliberately loses
the first suspend response, reports a false 404 before a real removal, and loses
the first successful removal response. The test checks that deadlines are
immutable, grace retains the files across worker restart, and removal requires
two absent observations. It also checks that an unscheduled control fixture
keeps both files. The deployed real Odoo engine has no removal endpoint.

Verified locally on 2026-12-12. Deployment and verification inside VM 100 are
pending an authorized guest session. The real Odoo demo remained available.
