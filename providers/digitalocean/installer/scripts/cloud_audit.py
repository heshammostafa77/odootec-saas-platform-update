#!/usr/bin/env python3
"""Audit local Helm-rendered cloud previews. No API calls or third-party parser."""
import argparse
import json
from pathlib import Path
import re


def audit(rendered):
    roles={};bindings=[];deployments=0
    for document in re.split(r'(?m)^---\s*$',rendered):
        body='\n'.join(line for line in document.splitlines() if not line.startswith('#')).strip()
        if not body:continue
        if 'rbac.authorization.k8s.io' in body and (body.startswith('{') or re.search(r'(?m)^apiVersion:\s*["\']?rbac\.authorization\.k8s\.io/',body)):
            try:o=json.loads(body)
            except ValueError:raise ValueError('Cloud RBAC must use auditable JSON documents') from None
            kind=o.get('kind');metadata=o.get('metadata',{})
            if kind in ['Role','ClusterRole']:
                if o.get('aggregationRule'):raise ValueError('Aggregated permissions are forbidden')
                key=(kind,metadata.get('namespace',''),metadata['name'])
                if key in roles:raise ValueError('Duplicate RBAC role')
                roles[key]=o
                for rule in o.get('rules',[]):
                    if set(rule)-{'apiGroups','resources','resourceNames','verbs'}:raise ValueError('Unexpected RBAC rule fields')
                    if not rule.get('verbs') or set(rule['verbs'])-{'get','list'}:raise ValueError('Cloud preview RBAC must be read-only')
                    if any('*' in value for field in ['apiGroups','resources','resourceNames'] for value in rule.get(field,[])):raise ValueError('Wildcard RBAC is forbidden')
                    allowed={'':['nodes','pods','namespaces','persistentvolumeclaims','persistentvolumes'],
                             'storage.k8s.io':['storageclasses','csinodes','volumeattachments'],
                             'postgresql.cnpg.io':['clusters']}
                    if not rule.get('apiGroups') or not rule.get('resources'):raise ValueError('Incomplete RBAC rule')
                    for group in rule['apiGroups']:
                        if group not in allowed or set(rule['resources'])-set(allowed[group]):raise ValueError('Unexpected RBAC resource')
                    if kind=='Role' and (rule['apiGroups']!=['postgresql.cnpg.io'] or rule['resources']!=['clusters'] or not rule.get('resourceNames') or rule['verbs']!=['get']):raise ValueError('Namespaced preview role exceeds named database read')
                    if kind=='ClusterRole' and 'postgresql.cnpg.io' in rule['apiGroups']:raise ValueError('Database reads must stay namespaced')
            elif kind in ['RoleBinding','ClusterRoleBinding']:bindings.append(o)
            else:raise ValueError('Unexpected RBAC object')
        elif re.search(r'(?m)^kind: Deployment$',body):
            if re.search(r'(?m)^  replicas: 1$',body) and 'command: ["node", "/app/server.mjs"]' in body:
                if 'strategy: {type: Recreate, rollingUpdate: null}' not in body:raise ValueError('Portal must use Recreate')
                deployments+=1
            elif 'command: ["node", "/app/server.mjs"]' in body:raise ValueError('Portal must remain one replica')
        if re.search(r'(?m)^kind: (?:PersistentVolume|VolumeAttachment|Job|CronJob|DaemonSet)$',body):raise ValueError('Unexpected static storage or executable worker resource')
    if len(roles)!=2 or len(bindings)!=2 or deployments!=1:raise ValueError('Expected two preview roles/bindings and one portal')
    used=set();subjects=set()
    for binding in bindings:
        ref=binding['roleRef'];namespace=binding.get('metadata',{}).get('namespace','') if ref['kind']=='Role' else ''
        key=(ref['kind'],namespace,ref['name'])
        if ref.get('apiGroup')!='rbac.authorization.k8s.io' or key not in roles:raise ValueError('External or missing role reference')
        if (binding['kind']=='RoleBinding')!=(ref['kind']=='Role'):raise ValueError('Unexpected binding scope')
        entries=binding.get('subjects',[])
        if len(entries)!=1 or entries[0].get('kind')!='ServiceAccount' or not entries[0].get('namespace'):raise ValueError('Unexpected RBAC subject')
        subjects.add((entries[0]['namespace'],entries[0]['name']));used.add(key)
    expected={(role['metadata']['namespace'],role['metadata']['name']) for role in roles.values() if role['kind']=='Role'}
    if subjects!=expected or len(used)!=2:raise ValueError('RBAC subjects/roles are inconsistent')
    for pattern in [r'find /data -mindepth',r'localVolumeRecycler',r'backupVolume',r'hostPath\s*:',r'(?m)^\s*volumeName\s*:',
                    r'10\.0\.0\.(?:50|51|52|53|54)\b',r'k8s-w0[12]\b',r'const pool=volumes.filter',r'nodeName\s*:\s*["\']?k8s-']:
        if re.search(pattern,rendered):raise ValueError('Local storage or fixed lab assumption found')
    if 'Cloud GitHub lifecycle remains disabled' not in rendered or 'cloudLifecycleEnabled=false' not in rendered:
        raise ValueError('Production lifecycle gate is missing')
    return {'checkpoint':'1F','readOnlyPreview':True,'roles':len(roles),'bindings':len(bindings),
            'portalReplicas':1,'liveAcceptance':False,'executedCloudActions':False}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--rendered',required=True)
    args=parser.parse_args()
    print(json.dumps(audit(Path(args.rendered).read_text(encoding='utf-8-sig')),indent=2))
