#!/usr/bin/env python3
"""Print the PersistentVolumes for the demo volume pool (README.md, "Volume pool").

Each demo uses two volumes on one worker (database and rollout backup), so N demos need N
pairs. Volume NN on a worker points to /var/lib/hmlab-volumes/demos-capped/pool-NN/data, which
must already be a mounted ext4 filesystem of --size-gib on that worker (pool-worker.sh).

  python3 pool-pvs.py --per-worker 8 --size-gib 1 > /tmp/demos-pool.yaml   # 8 volumes = 4 demos per worker
"""
import argparse

WORKERS = ('k8s-w01', 'k8s-w02')


def volume(worker, number, size):
    slot = f'pool-{number:02d}'
    return f"""apiVersion: v1
kind: PersistentVolume
metadata:
  name: hmlab-demos-{worker}-{slot}
  labels:
    hmlab.io/managed-local-slot: "true"
spec:
  capacity: {{storage: {size}Gi}}
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: demos-capped-local
  volumeMode: Filesystem
  local: {{path: /var/lib/hmlab-volumes/demos-capped/{slot}/data}}
  nodeAffinity:
    required:
      nodeSelectorTerms:
        - matchExpressions:
            - {{key: kubernetes.io/hostname, operator: In, values: [{worker}]}}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--per-worker', type=int, required=True, help='volumes per worker (two per demo)')
    parser.add_argument('--size-gib', type=int, default=1, help='size of each volume in GiB (as created by pool-worker.sh)')
    args = parser.parse_args()
    if not 2 <= args.per_worker <= 40 or args.per_worker % 2:
        parser.error('--per-worker must be an even number between 2 and 40')
    if not 1 <= args.size_gib <= 16:
        parser.error('--size-gib must be between 1 and 16')
    print('\n---\n'.join(volume(worker, n, args.size_gib) for worker in WORKERS for n in range(1, args.per_worker + 1)))


if __name__ == '__main__':
    main()
