#!/usr/bin/env python3
"""Print the PersistentVolumes for the demo volume pool (README.md, "Volume pool").

Each demo uses two 2 GiB volumes on one worker (database and rollout backup), so N demos
need N pairs. Volume NN on a worker points to /var/lib/hmlab-volumes/demos-capped/pool-NN/data,
which must already be a mounted 2 GiB ext4 filesystem on that worker.

  python3 pool-pvs.py --per-worker 20 > /tmp/demos-pool.yaml   # 20 volumes = 10 demos per worker
"""
import argparse

WORKERS = ('k8s-w01', 'k8s-w02')


def volume(worker, number):
    slot = f'pool-{number:02d}'
    return f"""apiVersion: v1
kind: PersistentVolume
metadata:
  name: hmlab-demos-{worker}-{slot}
  labels:
    hmlab.io/managed-local-slot: "true"
spec:
  capacity: {{storage: 2Gi}}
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
    args = parser.parse_args()
    if not 2 <= args.per_worker <= 40 or args.per_worker % 2:
        parser.error('--per-worker must be an even number between 2 and 40')
    print('\n---\n'.join(volume(worker, n) for worker in WORKERS for n in range(1, args.per_worker + 1)))


if __name__ == '__main__':
    main()
