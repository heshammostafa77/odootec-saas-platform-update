# HMLAB API audit rollout

See the [live activation checkpoint](../../../docs/CHECKPOINT.md#live-kubernetes-api-audit-activation)
for the deployed state and the host-side rollback copy.

The candidate uses metadata-only auditing, omits health probes and the
RequestReceived stage, and uses the blocking log backend. The proposed
pilot limits are 128 MiB per file and 32 rotated files, with gzip and a
seven-day age ceiling for rotated files. The count limit can expire history
earlier. At the preflight request rate, the roughly 4 GiB before compression
represented by the file limits may cover only about one to two days.
This candidate has no off-host sink. See the
[Kubernetes auditing guide](https://kubernetes.io/docs/tasks/debug/debug-cluster/audit/).

The patch rendered against HMLAB's Kubernetes 1.37.2 static Pod in a
scratch directory using `kubectl kustomize`. This verified patch application
and preservation of the original flags. The isolated K3s rehearsal
verified audit capture and rotation using smaller limits. Production
retention and API latency remain to be measured after activation.

During the maintenance window:

1. Confirm the HMLAB SSH and Kubernetes contexts, API readiness, local etcd
   health and disk headroom. Check for active builds, backups, imports and
   platform changes. Keep the SSH session available through the restart.
2. Save a root-only copy of the current manifest and its checksum outside
   the kubelet's watched directory. Create a mode 0700 root-owned audit log
   directory and install the policy as a root-owned mode 0600 file at the
   host paths in the patch. Render the patch against the fresh manifest and
   review the diff. Activate it with an atomic replacement of
   `/etc/kubernetes/manifests/kube-apiserver.yaml`.
3. Verify readiness and the audit mounts and flags. Confirm a benign API
   request produces a metadata event, the audit file is root-only and
   errors are absent. Confirm the portal, monitoring and project status.
   If readiness or audit validation fails, restore the original manifest
   atomically over SSH and verify API recovery.
4. After a full operating day, measure event volume, log growth, retained
   time span and API latency. Use that evidence to choose longer retention
   and whether to send logs to a restricted off-host sink. Preserve the
   audit settings in the kubeadm upgrade configuration before the next
   control-plane upgrade.

## Preserve auditing through a kubeadm upgrade

The audit flags and mounts are live in the static Pod. The saved
`kube-system/kubeadm-config` ClusterConfiguration still needs the audit
settings. Merge the seven audit flags into `apiServer.extraArgs` as
`name` and string `value` entries. Merge the two audit volumes into
`apiServer.extraVolumes` with their host and container paths, read-only
setting and path type. Preserve other entries. The
[static Pod patch](kube-apiserver+json.yaml) records the field values.

Validate a candidate with `kubeadm config validate --config`. Generate
the API server manifest with
`kubeadm init phase control-plane apiserver --config <candidate> --dry-run`
and inspect the generated file in the dry-run directory outside the
watched manifest path. Check the audit flags and mounts against the live
manifest. Use the merged kubeadm configuration or the standalone audit
patch as the source of these settings during regeneration. Combining
both would add duplicate audit flags and volume names. See the
[kubeadm reconfiguration guide](https://kubernetes.io/docs/tasks/administer-cluster/kubeadm/kubeadm-reconfigure/).
