#!/usr/bin/python3
"""Write Proxmox cluster, replication, backup and RustFS mirror status for the node_exporter textfile collector.

Read-only: `pvesh get` (cluster status, guests, replication, backup jobs and tasks, storage, PBS backup list),
`corosync-quorumtool -s`, /etc/pve/replication.cfg and the replication state file, `proxmox-backup-manager ... list`,
the PBS task archive, `zfs list` of the RustFS
mirror snapshots and `systemctl show`. It never starts a job. Run by hmlab-cluster-health.timer.
Every part is optional: a host without PBS, the mirror or a cluster simply writes fewer metrics.
"""
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time

OUTPUT = '/var/lib/hmlab-proxmox-exporter/cluster-health.prom'
PBS_ARCHIVE = '/var/log/proxmox-backup/tasks/archive'
MIRROR_DATASET = 'hdd-bulk/rustfs-copy'
MIRROR_UNIT = 'hmlab-rustfs-copy.service'
# PBS worker types (UPID field 6) and the job they belong to on the page.
PBS_KINDS = {'sync': 'sync', 'syncjob': 'sync', 'verify': 'verify', 'verificationjob': 'verify',
             'prune': 'prune', 'prunejob': 'prune', 'garbage_collection': 'gc'}


def escape(value):
    return str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', ' ').strip()[:200]


def labels(**items):
    return '{' + ','.join(f'{k}="{escape(v)}"' for k, v in items.items()) + '}'


def fmt(value):
    return str(int(value)) if float(value).is_integer() else repr(float(value))


def number(value):
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return value
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def sample(metric, value, **tags):
    value = number(value)
    return [] if value is None else [f'{metric}{labels(**tags) if tags else ""} {fmt(value)}']


def quorum_lines(text):
    """`corosync-quorumtool -s`: quorate flag, votes and the QDevice's vote."""
    fields = dict(re.findall(r'^([A-Z][A-Za-z ]+?):\s+(.+?)\s*$', text, re.M))
    lines = []
    if 'Quorate' in fields:
        lines += sample('hmlab_cluster_quorate', fields['Quorate'].lower().startswith('yes'))
    for metric, key in (('expected_votes', 'Expected votes'), ('total_votes', 'Total votes'), ('quorum_votes', 'Quorum')):
        lines += sample('hmlab_cluster_' + metric, (fields.get(key) or '').split(' ')[0])
    qdevice = re.search(r'^\s*0\s+(\d+)\s+(?:\S+\s+)?Qdevice\s*$', text, re.M)
    if qdevice:
        lines += sample('hmlab_cluster_qdevice_votes', qdevice.group(1))
    return lines


def cluster_lines(status):
    """`pvesh get /cluster/status`: cluster name and each member node's online flag."""
    lines = []
    for entry in status:
        if entry.get('type') == 'cluster':
            lines.append('hmlab_cluster_info' + labels(cluster=entry.get('name', '')) + ' 1')
            lines += sample('hmlab_cluster_nodes', entry.get('nodes'))
        elif entry.get('type') == 'node':
            lines += sample('hmlab_cluster_node_online', entry.get('online', 0), node=entry.get('name', ''),
                            nodeid=entry.get('nodeid', ''), ip=entry.get('ip', ''))
    return lines


def guest_lines(resources):
    """Where each VM or container runs, from `pvesh get /cluster/resources --type vm`. Templates are left out."""
    lines = []
    for guest in resources:
        if guest.get('template') or 'vmid' not in guest:
            continue
        lines += sample('hmlab_guest_running', guest.get('status') == 'running', vmid=guest['vmid'],
                        name=guest.get('name', ''), node=guest.get('node', ''), type=guest.get('type', ''))
    return lines


def replication_lines(jobs, names):
    """Built-in storage replication jobs whose source is this node (`pvesh get /nodes/<node>/replication`)."""
    lines = []
    for job in jobs:
        # Not 'job': Prometheus keeps that label for the scrape job and would rename this one to exported_job.
        tag = {'id': job.get('id', '')}
        guest = job.get('guest', '')
        lines.append('hmlab_replication_info' + labels(id=tag['id'], guest=guest, name=names.get(str(guest), ''),
                                                       target=job.get('target', ''), schedule=job.get('schedule', ''),
                                                       disabled=int(job.get('disable') not in (None, 0, '0', False))) + ' 1')
        for metric, key in (('last_sync_timestamp_seconds', 'last_sync'), ('last_try_timestamp_seconds', 'last_try'),
                            ('duration_seconds', 'duration'), ('fail_count', 'fail_count')):
            if number(job.get(key)) is not None and (key not in ('last_sync', 'last_try') or job.get(key)):
                lines += sample('hmlab_replication_' + metric, job[key], **tag)
        # next_sync is a small number (seconds from the epoch start) before the first run; only a real time counts.
        if (number(job.get('next_sync')) or 0) > 1e9:
            lines += sample('hmlab_replication_next_sync_timestamp_seconds', job['next_sync'], **tag)
        lines += sample('hmlab_replication_running', bool(job.get('pid')), **tag)
        if job.get('error'):
            lines.append('hmlab_replication_error' + labels(error=job['error'], **tag) + ' 1')
    return lines


def replication_jobs(config, state, node):
    """Jobs whose source is this node, from /etc/pve/replication.cfg and the local pve-replication-state.json.

    Read from the files, not `pvesh get /nodes/<node>/replication`: that call waits for the cluster-wide
    replication lock, which a long sync holds, and then times out.
    """
    jobs, job = [], None
    for line in config.splitlines():
        header = re.match(r'^(\w+):\s*(\S+)\s*$', line)
        if header:
            job = {'type': header.group(1), 'id': header.group(2), 'guest': int(header.group(2).split('-')[0])}
            jobs.append(job)
        elif job is not None and line[:1].isspace() and line.strip():
            key, _, value = line.strip().partition(' ')
            job[key] = value.strip()
    out = []
    for job in jobs:
        if job.get('source', node) != node:
            continue
        current = (state.get(str(job['guest'])) or {}).get(f"{job['type']}/{job.get('target', '')}") or {}
        job.update({key: current[key] for key in ('last_sync', 'last_try', 'duration', 'fail_count', 'error', 'pid')
                    if key in current})
        every = re.match(r'^\*/(\d+)$', job.get('schedule', '*/15'))
        if every and job.get('last_try'):
            period = int(every.group(1)) * 60
            job['next_sync'] = (int(job['last_try']) // period + 1) * period
        out.append(job)
    return out


def backup_job_lines(jobs):
    """Scheduled vzdump jobs (cluster-wide config)."""
    lines = []
    for job in jobs:
        if job.get('type', 'vzdump') != 'vzdump':
            continue
        lines.append('hmlab_backup_job_info' + labels(id=job.get('id', ''), storage=job.get('storage', ''),
                                                      schedule=job.get('schedule', ''), guests=job.get('vmid', 'all'),
                                                      enabled=int(job.get('enabled', 1) not in (0, '0'))) + ' 1')
        if (number(job.get('next-run')) or 0) > 1e9:
            lines += sample('hmlab_backup_job_next_run_timestamp_seconds', job['next-run'], id=job.get('id', ''))
    return lines


def vzdump_task_lines(tasks):
    """The newest finished vzdump task on this node: when it ended and whether it was OK."""
    done = [t for t in tasks if t.get('type') == 'vzdump' and number(t.get('endtime'))]
    if not done:
        return []
    last = max(done, key=lambda t: t['endtime'])
    status = str(last.get('status', ''))
    return (sample('hmlab_backup_task_last_end_timestamp_seconds', last['endtime']) +
            sample('hmlab_backup_task_last_start_timestamp_seconds', last.get('starttime')) +
            sample('hmlab_backup_task_last_ok', status == 'OK') +
            ['hmlab_backup_task_last_status' + labels(status=status) + ' 1'])


def backup_content_lines(storage, content, names):
    """Newest backup per guest on a backup storage, with how many it keeps and its verify state."""
    latest, counts = {}, {}
    for item in content:
        vmid, ctime = item.get('vmid'), number(item.get('ctime'))
        if vmid is None or ctime is None:
            continue
        counts[vmid] = counts.get(vmid, 0) + 1
        if ctime > number(latest.get(vmid, {}).get('ctime') or 0):
            latest[vmid] = item
    lines = []
    for vmid, item in sorted(latest.items()):
        tag = {'storage': storage, 'vmid': vmid}
        name = names.get(str(vmid)) or item.get('notes') or ''
        lines.append('hmlab_backup_guest_info' + labels(name=str(name).splitlines()[0] if name else '', **tag) + ' 1')
        lines += sample('hmlab_backup_latest_timestamp_seconds', item['ctime'], **tag)
        lines += sample('hmlab_backup_latest_size_bytes', item.get('size'), **tag)
        lines += sample('hmlab_backup_count', counts[vmid], **tag)
        state = (item.get('verification') or {}).get('state')
        if state:
            lines += sample('hmlab_backup_latest_verified', state == 'ok', **tag)
    return lines


def storage_lines(storages):
    lines = []
    for item in storages:
        if not item.get('enabled', 1) or not item.get('active'):
            continue
        tag = {'storage': item.get('storage', '')}
        lines.append('hmlab_storage_info' + labels(type=item.get('type', ''), content=item.get('content', ''),
                                                   shared=int(bool(item.get('shared'))), **tag) + ' 1')
        lines += sample('hmlab_storage_total_bytes', item.get('total'), **tag)
        lines += sample('hmlab_storage_used_bytes', item.get('used'), **tag)
    return lines


def unescape(value):
    return re.sub(r'\\x([0-9a-fA-F]{2})', lambda m: chr(int(m.group(1), 16)), value)


def pbs_task_lines(archive):
    """Last finished sync, verify, prune and garbage collection per PBS job, from the task archive.

    Each archive line is `UPID:node:pid:pstart:task:starttime:type:id:user: <endtime hex> <status>`.
    """
    last = {}
    for line in archive.splitlines():
        match = re.match(r'^(UPID:[^ ]+:) ([0-9A-Fa-f]+) (.+)$', line.strip())
        if not match:
            continue
        parts = match.group(1).split(':')
        kind = PBS_KINDS.get(parts[6] if len(parts) > 8 else '')
        if not kind:
            continue
        job = unescape(parts[7])
        end = int(match.group(2), 16)
        if end >= last.get((kind, job), (0,))[0]:
            last[(kind, job)] = (end, match.group(3).strip(), int(parts[5], 16))
    lines = []
    for (kind, job), (end, status, start) in sorted(last.items()):
        tag = {'kind': kind, 'id': job}
        lines += sample('hmlab_pbs_task_last_end_timestamp_seconds', end, **tag)
        lines += sample('hmlab_pbs_task_last_duration_seconds', max(0, end - start), **tag)
        lines += sample('hmlab_pbs_task_last_ok', status == 'OK', **tag)
        lines.append('hmlab_pbs_task_last_status' + labels(status=status, **tag) + ' 1')
    return lines


def pbs_lines(datastores, usage, sync_jobs, verify_jobs, prune_jobs):
    lines = []
    for store in datastores:
        lines.append('hmlab_pbs_job_info' + labels(kind='gc', id=store.get('name', ''), store=store.get('name', ''),
                                                   schedule=store.get('gc-schedule', ''), remote='') + ' 1')
    for item in usage:
        tag = {'store': item.get('store', '')}
        lines += sample('hmlab_pbs_datastore_total_bytes', item.get('total'), **tag)
        lines += sample('hmlab_pbs_datastore_used_bytes', item.get('used'), **tag)
        if (number(item.get('estimated-full-date')) or 0) > 1e9:
            lines += sample('hmlab_pbs_datastore_estimated_full_timestamp_seconds', item['estimated-full-date'], **tag)
    for kind, jobs in (('sync', sync_jobs), ('verify', verify_jobs), ('prune', prune_jobs)):
        for job in jobs:
            remote = job.get('remote', '') + (':' + job['remote-store'] if job.get('remote-store') else '')
            lines.append('hmlab_pbs_job_info' + labels(kind=kind, id=job.get('id', ''), store=job.get('store', ''),
                                                       schedule=job.get('schedule', ''), remote=remote) + ' 1')
    return lines


def mirror_lines(snapshots, used, result):
    """The RustFS mirror: rustfs-copy.sh takes a `@nightly-` snapshot only after a successful copy."""
    times = [number(created) for name, created in (line.split('\t')[:2] for line in snapshots.splitlines() if '\t' in line)
             if '@nightly-' in name and number(created)]
    lines = sample('hmlab_rustfs_mirror_snapshots', len(times))
    if times:
        lines += sample('hmlab_rustfs_mirror_last_success_timestamp_seconds', max(times))
    lines += sample('hmlab_rustfs_mirror_used_bytes', used.strip() or None)
    if result:
        lines += sample('hmlab_rustfs_mirror_failed', result.strip() not in ('success', ''))
    return lines


def run(command, parse=True):
    result = subprocess.run(command, capture_output=True, text=True, timeout=90, check=False)
    if result.returncode:
        raise OSError(command[0] + ' failed')
    return json.loads(result.stdout) if parse else result.stdout


def pvesh(path, *args):
    return run(['pvesh', 'get', path, '--output-format', 'json', *args])


def part(name, lines, build):
    """Run one collector part; record whether it worked so the page can say what is missing."""
    try:
        lines += build()
        ok = 1
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
        ok = 0
    lines.append(f'hmlab_cluster_health_collect_success{labels(part=name)} {ok}')


def collect(node=None):
    node = node or socket.gethostname().split('.')[0]
    lines, names, guests = [], {}, []
    clustered = os.path.exists('/etc/pve/corosync.conf')

    def resources():
        guests[:] = pvesh('/cluster/resources', '--type', 'vm')
        names.update({str(g['vmid']): g.get('name', '') for g in guests if 'vmid' in g})
        return guest_lines([g for g in guests if g.get('node') == node])

    def storage():
        items = pvesh(f'/nodes/{node}/storage')
        out = storage_lines(items)
        for item in items:
            if item.get('active') and item.get('enabled', 1) and 'backup' in str(item.get('content', '')).split(',') \
                    and item.get('type') == 'pbs':
                out += backup_content_lines(item['storage'],
                                            pvesh(f'/nodes/{node}/storage/{item["storage"]}/content', '--content', 'backup'),
                                            names)
        return out

    if os.path.exists('/usr/bin/pvesh'):
        if clustered:
            part('quorum', lines, lambda: quorum_lines(run(['corosync-quorumtool', '-s'], parse=False)))
            part('cluster', lines, lambda: cluster_lines(pvesh('/cluster/status')))
        part('guests', lines, resources)
        def replication():
            state = '/var/lib/pve-manager/pve-replication-state.json'
            config = open('/etc/pve/replication.cfg', encoding='utf-8').read() if os.path.exists('/etc/pve/replication.cfg') else ''
            current = json.load(open(state, encoding='utf-8')) if os.path.exists(state) else {}
            return replication_lines(replication_jobs(config, current, node), names)
        part('replication', lines, replication)
        part('backup_jobs', lines, lambda: backup_job_lines(pvesh('/cluster/backup')))
        part('backup_tasks', lines, lambda: vzdump_task_lines(
            pvesh(f'/nodes/{node}/tasks', '--typefilter', 'vzdump', '--limit', '20')))
        part('storage', lines, storage)
    if os.path.exists('/usr/sbin/proxmox-backup-manager'):
        def pbs():
            manager = ['proxmox-backup-manager']
            listing = lambda *what: run(manager + list(what) + ['--output-format', 'json'])
            return pbs_lines(listing('datastore', 'list'),
                             run(['proxmox-backup-debug', 'api', 'get', '/status/datastore-usage', '--output-format', 'json']),
                             listing('sync-job', 'list'), listing('verify-job', 'list'), listing('prune-job', 'list'))
        part('pbs', lines, pbs)
        if os.path.exists(PBS_ARCHIVE):
            part('pbs_tasks', lines, lambda: pbs_task_lines(open(PBS_ARCHIVE, encoding='utf-8', errors='replace').read()))
    if subprocess.run(['zfs', 'list', '-H', MIRROR_DATASET], capture_output=True, check=False).returncode == 0:
        part('rustfs_mirror', lines, lambda: mirror_lines(
            run(['zfs', 'list', '-H', '-p', '-t', 'snapshot', '-o', 'name,creation', MIRROR_DATASET], parse=False),
            run(['zfs', 'list', '-H', '-p', '-o', 'used', MIRROR_DATASET], parse=False),
            run(['systemctl', 'show', MIRROR_UNIT, '-p', 'Result', '--value'], parse=False)))
    lines.append(f'hmlab_cluster_health_collected_timestamp_seconds {time.time():.0f}')
    return '\n'.join(lines) + '\n'


def main():
    output = sys.argv[1] if len(sys.argv) > 1 else OUTPUT
    text = collect()
    handle, temporary = tempfile.mkstemp(dir=os.path.dirname(output) or '.', prefix='.cluster-health.')
    with os.fdopen(handle, 'w') as stream:
        stream.write(text)
    os.chmod(temporary, 0o644)
    os.replace(temporary, output)


if __name__ == '__main__':
    main()
