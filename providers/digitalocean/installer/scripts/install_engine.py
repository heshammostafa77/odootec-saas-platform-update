#!/usr/bin/env python3
"""Resumable OFFLINE installer. Only the explicit in-memory SimulationClient works.
No Kubernetes, Helm, DNS, Terraform or provider transport is implemented here.
"""
import copy
import hashlib
import json
import os
import re
import tempfile
import uuid
from contextlib import contextmanager
from pathlib import Path

LABEL = 'odoo-platform.io/installation'
OP = 'odoo-platform.io/install-operation'
ALLOWED = {'Namespace', 'ConfigMap', 'CustomResourceDefinition', 'NetworkPolicy',
           'Deployment', 'StatefulSet', 'DaemonSet', 'Service', 'ServiceAccount',
           'Role', 'RoleBinding', 'ClusterRole', 'ClusterRoleBinding',
           'MutatingWebhookConfiguration', 'ValidatingWebhookConfiguration',
           'ValidatingAdmissionPolicy', 'ValidatingAdmissionPolicyBinding',
           'PodDisruptionBudget', 'Pod', 'Job', 'CronJob', 'Prometheus', 'Alertmanager',
           'ServiceMonitor', 'PodMonitor', 'PrometheusRule', 'Probe',
           'Issuer', 'Certificate', 'GatewayClass', 'Gateway', 'HTTPRoute',
           'Cluster', 'ObjectStore', 'ScheduledBackup', 'EnvoyProxy'}

class Refused(ValueError):
    """Intentionally sanitized, metadata-only diagnostics."""


def sha(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def key(obj):
    m = obj['metadata']
    return '|'.join([obj['apiVersion'], obj['kind'], m.get('namespace', ''), m['name']])


def content(obj):
    obj = copy.deepcopy(obj)
    obj.pop('status', None)
    m = obj['metadata']
    for f in ['uid', 'resourceVersion', 'generation', 'creationTimestamp', 'managedFields']:
        m.pop(f, None)
    (m.get('annotations') or {}).pop(OP, None)
    if not m.get('annotations'): m.pop('annotations', None)
    return obj


def identity(obj):
    return {k: obj['metadata'].get(k) for k in ['uid', 'resourceVersion']}


class Journal:
    """Atomic metadata journal; OS lock covers an entire local engine advance.
    This is a single-laptop lock, not distributed cluster coordination.
    """
    def __init__(self, path):
        self.path = Path(path)

    @contextmanager
    def locked(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        lock = self.path.with_suffix(self.path.suffix + '.lock')
        fd = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
        try:
            if os.name == 'nt':
                import msvcrt
                if os.fstat(fd).st_size == 0: os.write(fd, b'0')
                os.lseek(fd, 0, 0); msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd); raise Refused('Journal is busy on this laptop') from None
        try:
            yield
        finally:
            if os.name == 'nt':
                os.lseek(fd, 0, 0); msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)

    def read(self):
        return json.loads(self.path.read_text()) if self.path.exists() else None

    def save(self, data, expected):
        current = self.read()
        if (current or {}).get('revision', 0) != expected:
            raise Refused('Journal revision changed')
        result = copy.deepcopy(data); result['revision'] = expected + 1
        fd, name = tempfile.mkstemp(prefix='.install-', dir=self.path.parent)
        try:
            with os.fdopen(fd, 'w') as stream:
                json.dump(result, stream, sort_keys=True); stream.write('\n')
                stream.flush(); os.fsync(stream.fileno())
            os.replace(name, self.path)
            if os.name != 'nt':
                d = os.open(self.path.parent, os.O_RDONLY)
                try: os.fsync(d)
                finally: os.close(d)
        finally:
            if os.path.exists(name): os.unlink(name)
        data['revision'] = result['revision']


class SimulationClient:
    """Explicit fake API, retaining object bodies IN MEMORY ONLY.
    Readiness must be supplied; missing evidence is never considered success.
    """
    def __init__(self, context, cluster_uid):
        self.context = context; self.cluster_uid = cluster_uid
        self.objects = {}; self.ready = {}; self.secret_receipts = {}
        self.writes = []; self.lose_response = False

    def read(self, resource): return copy.deepcopy(self.objects.get(resource))

    def write(self, obj, expected, operation):
        k = key(obj); old = self.objects.get(k)
        if (identity(old) if old else None) != expected:
            raise Refused('API precondition changed')
        new = copy.deepcopy(obj); m = new['metadata']
        m['uid'] = old['metadata']['uid'] if old else str(uuid.uuid4())
        m['resourceVersion'] = str(int(old['metadata']['resourceVersion']) + 1) if old else '1'
        m['annotations'] = {**(m.get('annotations') or {}), OP: operation}
        self.objects[k] = new; self.writes.append(k)
        if self.lose_response:
            self.lose_response = False
            raise ConnectionError('Simulated lost write response')
        return copy.deepcopy(new)


def validate_plan(plan):
    if plan.get('applyEnabled') is not False or plan.get('providerAcceptance') is not False:
        raise Refused('Only a disabled offline plan is accepted')
    for name in ['configSHA256', 'policySHA256', 'artifactSHA256']:
        if not re.fullmatch('[a-f0-9]{64}', plan.get(name, '')):
            raise Refused('Plan binding hash missing')
    seen = set(); resources = set()
    for step in plan['steps']:
        if step['id'] in seen or not set(step['dependsOn']).issubset(seen):
            raise Refused('Dependency graph is not ordered')
        seen.add(step['id'])
        if not 1 <= step['timeoutSeconds'] <= 3600: raise Refused('Unbounded readiness deadline')
        for obj in step['objects']:
            if obj['kind'] not in ALLOWED or obj['metadata'].get('labels', {}).get(LABEL) != plan['installation']:
                raise Refused('Unsupported resource or ownership')
            if key(obj) in resources: raise Refused('Duplicate resource identity')
            resources.add(key(obj))
            if 'data' in obj and obj['kind'] != 'ConfigMap': raise Refused('Credential bodies refused')


def destructive(old, new):
    kind = new['kind']; before = content(old); after = content(new)
    if before == after: return False
    if kind in ['CustomResourceDefinition', 'Pod', 'Job', 'GatewayClass']:
        return before.get('spec') != after.get('spec')
    if kind in ['RoleBinding', 'ClusterRoleBinding']:
        return before.get('roleRef') != after.get('roleRef')
    if kind == 'Service':
        return any(before.get('spec', {}).get(k) != after.get('spec', {}).get(k)
                   for k in ['type', 'clusterIP', 'clusterIPs', 'loadBalancerIP'])
    if kind == 'Cluster':
        a = before['spec']; b = after['spec']
        return any(a.get(k) != b.get(k) for k in ['imageName', 'bootstrap', 'storage', 'walStorage']) or b.get('instances', 0) < a.get('instances', 0)
    if kind == 'ObjectStore':
        a = before['spec'].get('configuration', {}); b = after['spec'].get('configuration', {})
        return any(a.get(k) != b.get(k) for k in ['destinationPath', 'endpointURL', 's3Credentials'])
    if kind in ['Deployment', 'DaemonSet'] and before['spec'].get('selector') != after['spec'].get('selector'):
        return True
    if kind == 'StatefulSet':
        return before['spec'].get('volumeClaimTemplates') != after['spec'].get('volumeClaimTemplates')
    return False


def _owned(obj, installation):
    if not obj or obj['metadata'].get('labels', {}).get(LABEL) != installation or obj['metadata'].get('deletionTimestamp') or not all(identity(obj).values()):
        raise Refused('Foreign, deleting or unidentified resource')


def advance(plan, journal, client, *, cluster_uid, reviewed_plan_sha, observations=None,
            now=0, new_attempt=False):
    """Advance one simulated run until waiting or complete. All writes are fake.
    Existing resources require prior receipts or explicit reviewed UID/RV observations.
    A reviewed hash is mandatory even for resume; no hash authorizes live actions.
    """
    if type(client) is not SimulationClient:
        raise Refused('Live installer transport is disabled')
    validate_plan(plan)
    ph = sha(plan)
    if reviewed_plan_sha != ph: raise Refused('Exact plan review required')
    binding = {'context': plan['context'], 'clusterUID': cluster_uid, 'installation': plan['installation']}
    if not cluster_uid or (client.context, client.cluster_uid) != (binding['context'], cluster_uid):
        raise Refused('Saved target context or cluster identity differs')
    observations = observations or {}
    with journal.locked():
        state = journal.read()
        if state and state['binding'] != binding: raise Refused('Journal target differs')
        if state and state['planSHA256'] != ph and not (new_attempt and state['status'] == 'complete'):
            raise Refused('Changed plan requires a reviewed completed-run update')
        if state and state['status'] == 'paused': return copy.deepcopy(state)
        if state is None or new_attempt:
            if state and state['status'] != 'complete': raise Refused('Cannot replace an unfinished attempt')
            prior = state or {}
            state = {'schemaVersion': 1, 'revision': prior.get('revision', 0), 'binding': binding,
                     'planSHA256': ph, 'configSHA256': plan['configSHA256'],
                     'policySHA256': plan['policySHA256'], 'artifactSHA256': plan['artifactSHA256'],
                     'attempt': str(uuid.uuid4()), 'status': 'running', 'steps': {},
                     'receipts': prior.get('receipts', {}), 'intents': {}, 'secretReceipts': prior.get('secretReceipts', {})}
            journal.save(state, state['revision'])
        # Verify the COMPLETE prior inventory, including resources absent in a new plan.
        # Removal is not cleanup authorization. No deletion API exists in this engine.
        for k, receipt in state['receipts'].items():
            if state['intents'].get(k, {}).get('status') == 'pending': continue
            obj = client.read(k); _owned(obj, binding['installation'])
            if identity(obj) != receipt['identity'] or sha(content(obj)) != receipt['contentSHA256']:
                raise Refused('Recorded resource identity or content drifted')
        for k, receipt in state['secretReceipts'].items():
            if client.secret_receipts.get(k) != receipt: raise Refused('Secret identity evidence changed')
        if state['status'] == 'complete': return copy.deepcopy(state)
        for step in plan['steps']:
            sid = step['id']
            if state['steps'].get(sid, {}).get('status') == 'complete': continue
            progress = state['steps'].setdefault(sid, {'status': 'running', 'deadline': now + step['timeoutSeconds']})
            journal.save(state, state['revision'])
            if now >= progress['deadline']:
                progress['status'] = 'timeout'; state['status'] = 'paused'
                journal.save(state, state['revision']); return copy.deepcopy(state)
            for desired in step['objects']:
                k = key(desired)
                if k in state['intents'] and state['intents'][k]['status'] == 'complete': continue
                obj = client.read(k); intent = state['intents'].get(k)
                if intent:
                    if intent.get('action') == 'noop':
                        _owned(obj, binding['installation'])
                        if identity(obj) != intent['expected'] or sha(content(obj)) != intent['desiredSHA256']:
                            raise Refused('Interrupted no-op resource changed')
                    elif obj and obj['metadata'].get('annotations', {}).get(OP) == intent['operation'] and sha(content(obj)) == intent['desiredSHA256']:
                        if intent['expected'] and identity(obj)['uid'] != intent['expected']['uid']:
                            raise Refused('Interrupted update resource was replaced')
                        _owned(obj, binding['installation'])
                    else:
                        if (identity(obj) if obj else None) != intent['expected']:
                            raise Refused('Interrupted write identity changed')
                        obj = client.write(desired, intent['expected'], intent['operation'])
                else:
                    if obj:
                        _owned(obj, binding['installation'])
                        expected = state['receipts'].get(k, {}).get('identity') or observations.get(k)
                        if expected != identity(obj): raise Refused('Existing resource needs exact reviewed UID/RV')
                        if not step.get('initialOnly') and destructive(obj, desired):
                            raise Refused('Destructive drift requires a separate operation')
                    unchanged = obj is not None and (step.get('initialOnly') or content(obj) == content(desired))
                    intent = {'operation': str(uuid.uuid4()), 'expected': identity(obj) if obj else None,
                              'desiredSHA256': sha(content(obj if unchanged else desired)), 'status': 'pending',
                              'action': 'noop' if unchanged else 'write'}
                    state['intents'][k] = intent
                    journal.save(state, state['revision'])  # Durable BEFORE write.
                    if not unchanged: obj = client.write(desired, intent['expected'], intent['operation'])
                state['receipts'][k] = {'identity': identity(obj), 'contentSHA256': sha(content(obj))}
                intent['status'] = 'complete'
                journal.save(state, state['revision'])
            for ref in step.get('secretReferences', []):
                k = ref['namespace'] + '/' + ref['name']; receipt = client.secret_receipts.get(k)
                if not receipt or set(receipt) != {'uid', 'resourceVersion', 'installation', 'keys'} or not receipt['uid'] or not receipt['resourceVersion'] or receipt['installation'] != binding['installation'] or sorted(receipt['keys']) != sorted(ref['keys']):
                    raise Refused('Owned Secret transport evidence missing or mismatched')
                state['secretReceipts'][k] = copy.deepcopy(receipt)
            # Evidence is bound to the full step hash AND this target/attempt/resource set.
            expected_ready = {'stepSHA256': sha(step), 'clusterUID': cluster_uid,
                              'attempt': state['attempt'], 'identities': {key(o): identity(client.read(key(o))) for o in step['objects']},
                              'secretReceipts': {r['namespace']+'/'+r['name']: state['secretReceipts'][r['namespace']+'/'+r['name']] for r in step.get('secretReferences', [])}}
            if client.ready.get(sid) != expected_ready:
                if now >= progress['deadline']:
                    progress['status'] = 'timeout'; state['status'] = 'paused'
                journal.save(state, state['revision']); return copy.deepcopy(state)
            progress['status'] = 'complete'; journal.save(state, state['revision'])
        state['status'] = 'complete'; journal.save(state, state['revision'])
        return copy.deepcopy(state)


def execute_live(*args, **kwargs):
    raise Refused('Live installer transport is disabled; cloud creation is not authorized')
