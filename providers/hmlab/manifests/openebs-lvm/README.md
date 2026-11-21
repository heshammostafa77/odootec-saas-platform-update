# OpenEBS LVM LocalPV (growable local volumes)

Installed 2026-11-21 as a trial. Gives HMLAB a storage class whose volumes can be **grown while in
use**. The older `hmlab-*-capped-local` classes are fixed 2 GiB loop-file volumes on the workers'
root disk and cannot grow. Nothing uses `hmlab-lvm` yet: existing projects stay on their current
volumes, and moving one is a separate, planned step.

## Disks (Proxmox)

Each worker VM has a second virtual disk just for this volume group:

| VM | Disk | Storage | Size | Settings |
|---|---|---|---|---|
| k8s-w01 | `scsi1` (`/dev/sdb`) | `hmlab-16tb` | 300 GiB | VirtIO SCSI single, raw, Discard on, IO thread on, no cache |
| k8s-w02 | `scsi1` (`/dev/sdb`) | `hmlab-16tb` | 300 GiB | same |

On each worker the whole disk is one LVM physical volume in volume group **`hmlab-lvm`**:

```bash
D=/dev/disk/by-id/scsi-0QEMU_QEMU_HARDDISK_drive-scsi1   # check it is the new, empty disk first
sudo pvcreate "$D" && sudo vgcreate hmlab-lvm "$D"
echo dm_snapshot | sudo tee /etc/modules-load.d/hmlab-lvm.conf && sudo modprobe dm_snapshot
```

`hmlab-16tb` is a spinning disk. A 500 × 8 KiB fsync test took about 50 ms per write both on this disk
and on the current root disk (`sda`), so it is not slower than today's project storage.

## Install

Chart `lvm-localpv` **1.10.1** from `https://openebs.github.io/lvm-localpv` (sha256
`ab079a4944d4e32315cd3063f0955a5fb135c02542f517bc06295137aefcb350`, matches the repository index).
Images: `docker.io/openebs/lvm-driver:1.10.1` and the `registry.k8s.io/sig-storage` CSI sidecars.
Anonymous usage analytics are turned off in `values.yaml`.

```bash
helm install openebs-lvm lvm-localpv-1.10.1.tgz -n openebs --create-namespace -f values.yaml --wait
kubectl apply -f storageclass.yaml
kubectl -n openebs get lvmnodes   # both workers list hmlab-lvm with free space
```

The chart also installs the VolumeSnapshot CRDs and the cluster's only snapshot-controller (none was
installed before).

## Storage class `hmlab-lvm`

Not the default class. `WaitForFirstConsumer`, so a volume is created on the node where its pod is
scheduled, and it stays on that node like the current local volumes. `allowVolumeExpansion: true`:
raise the claim's `spec.resources.requests.storage` and the volume and ext4 filesystem grow online
(about a minute). Volumes can never shrink. `reclaimPolicy: Retain`: deleting a claim keeps the data.
To really remove it, delete the PV, then `kubectl -n openebs delete lvmvolume <pv-name>` (that removes
the logical volume).

## Trial (2026-11-21)

A 1 GiB test volume on k8s-w02 was written to (200 MB, with a checksum). It was grown to 3 GiB while
the pod kept running: the pod did not restart, the checksum still matched, and 1.5 GB more could be
written. Then everything was deleted, leaving `hmlab-lvm` with 300 GiB free and no logical volumes.

## Rollback

With no volumes in use: `kubectl delete storageclass hmlab-lvm`, `helm uninstall openebs-lvm -n openebs`
(the CRDs are kept), then on each worker `sudo vgremove hmlab-lvm && sudo pvremove <disk>` and detach
`scsi1` in Proxmox.
