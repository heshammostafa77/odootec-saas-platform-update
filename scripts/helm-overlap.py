#!/usr/bin/env python3
"""Fail when two rendered Helm releases would create the same Kubernetes object.

The demo engine is a second install of the portal chart next to platform-setup; Helm refuses
to adopt an object another release owns, and a shared name in the gateway namespace or a
cluster-scoped name would block the install or couple the two.

  scripts/helm-overlap.py <first.yaml> <first-namespace> <second.yaml> <second-namespace>
"""
import re
import sys

CLUSTER = {'ClusterRole', 'ClusterRoleBinding', 'StorageClass', 'Namespace', 'PersistentVolume',
           'CustomResourceDefinition', 'PriorityClass', 'ValidatingWebhookConfiguration', 'MutatingWebhookConfiguration'}


def objects(path, default):
    found = set()
    with open(path, encoding='utf-8') as handle:
        for document in handle.read().split('\n---\n'):
            kind = re.search(r'^kind: (\S+)', document, re.M)
            name = re.search(r'^  name: (\S+)', document, re.M)
            namespace = re.search(r'^  namespace: (\S+)', document, re.M)
            if kind and name:
                scope = '' if kind.group(1) in CLUSTER else (namespace.group(1) if namespace else default)
                found.add((kind.group(1), scope, name.group(1).strip('"')))
    return found


def main():
    first, first_ns, second, second_ns = sys.argv[1:5]
    shared = sorted(objects(first, first_ns) & objects(second, second_ns))
    for kind, namespace, name in shared:
        print(f'{kind} {namespace + "/" if namespace else ""}{name} is rendered by both releases')
    sys.exit(1 if shared else 0)


if __name__ == '__main__':
    main()
