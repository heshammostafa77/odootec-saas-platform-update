#!/usr/bin/python3
"""Write NVMe SMART and ZFS pool health for the node_exporter textfile collector.

Read-only: runs `smartctl -j -H -A -i` per NVMe namespace and `zpool status -j`.
It never starts a self-test, a scrub or a trim. Run by hmlab-disk-health.timer.
"""
import glob
import json
import os
import re
import subprocess
import sys
import tempfile
import time

OUTPUT = '/var/lib/hmlab-proxmox-exporter/disk-health.prom'
NVME_UNIT = 512000  # One NVMe "data unit" is 1000 sectors of 512 bytes.


def escape(value):
    return str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', ' ').strip()


def labels(**items):
    return '{' + ','.join(f'{k}="{escape(v)}"' for k, v in items.items()) + '}'


def fmt(value):
    """Exact sample value: integers without exponent, so large counters keep every digit."""
    return str(int(value)) if float(value).is_integer() else repr(float(value))


def run(command):
    # smartctl sets bit flags in its exit status for drive conditions, so only the JSON is trusted.
    result = subprocess.run(command, capture_output=True, text=True, timeout=60, check=False)
    return json.loads(result.stdout)


def number(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError:
            for pattern in ('%a %b %d %H:%M:%S %Y', '%a %b %d %H:%M:%S %Z %Y'):
                try:
                    return time.mktime(time.strptime(value.strip(), pattern))
                except ValueError:
                    pass
    return None


def nvme_lines(device, data):
    """Metric lines for one `smartctl -j` document; device is the controller name (nvme1)."""
    log = data.get('nvme_smart_health_information_log')
    if not isinstance(log, dict):
        return [f'hmlab_nvme_collect_success{labels(device=device)} 0']
    tag = labels(device=device)
    lines = [f'hmlab_nvme_collect_success{tag} 1',
             'hmlab_nvme_info' + labels(device=device, model=data.get('model_name', ''),
                                         serial=data.get('serial_number', ''),
                                         firmware=data.get('firmware_version', '')) + ' 1']
    passed = (data.get('smart_status') or {}).get('passed')
    if isinstance(passed, bool):
        lines.append(f'hmlab_nvme_smart_passed{tag} {int(passed)}')
    capacity = data.get('nvme_total_capacity') or (data.get('user_capacity') or {}).get('bytes')
    fields = [('critical_warning', 'critical_warning', 1), ('available_spare_percent', 'available_spare', 1),
              ('available_spare_threshold_percent', 'available_spare_threshold', 1),
              ('percentage_used', 'percentage_used', 1), ('media_errors_total', 'media_errors', 1),
              ('error_log_entries_total', 'num_err_log_entries', 1), ('unsafe_shutdowns_total', 'unsafe_shutdowns', 1),
              ('power_on_hours_total', 'power_on_hours', 1), ('power_cycles_total', 'power_cycles', 1),
              ('data_written_bytes_total', 'data_units_written', NVME_UNIT),
              ('data_read_bytes_total', 'data_units_read', NVME_UNIT), ('temperature_celsius', 'temperature', 1),
              ('warning_temperature_minutes_total', 'warning_temp_time', 1),
              ('critical_temperature_minutes_total', 'critical_comp_time', 1)]
    for name, key, scale in fields:
        value = number(log.get(key))
        if value is not None:
            lines.append(f'hmlab_nvme_{name}{tag} {fmt(value * scale)}')
    if number(capacity):
        lines.append(f'hmlab_nvme_capacity_bytes{tag} {int(number(capacity))}')
    return lines


def walk(vdev):
    yield vdev
    for child in (vdev.get('vdevs') or {}).values():
        yield from walk(child)


def pool_lines(name, pool, created=None):
    tag = labels(pool=name)
    root = (pool.get('vdevs') or {}).get(name) or {}
    tops = list((root.get('vdevs') or {}).values())
    kinds = [re.sub(r'\d+$', '', str(v.get('vdev_type', 'disk'))) for v in tops]
    redundant = bool(tops) and all(kind in ('mirror', 'raidz', 'draid') for kind in kinds)
    layout = 'stripe' if all(kind in ('disk', 'file') for kind in kinds) else \
        ' + '.join(f'{kinds.count(k)} × {k}' for k in dict.fromkeys(kinds))
    lines = [f'hmlab_zpool_state{labels(pool=name, state=pool.get("state", "UNKNOWN"))} 1',
             f'hmlab_zpool_info{labels(pool=name, layout=layout)} 1',
             f'hmlab_zpool_redundant{tag} {int(redundant)}',
             f'hmlab_zpool_devices{tag} {sum(1 for v in walk(root) if v.get("vdev_type") in ("disk", "file"))}']
    for kind in ('read', 'write', 'checksum'):
        total = sum(number(v.get(kind + '_errors')) or 0 for v in walk(root))
        lines.append(f'hmlab_zpool_device_errors{labels(pool=name, type=kind)} {fmt(total)}')
    lines.append(f'hmlab_zpool_data_errors{tag} {fmt(number(pool.get("error_count")) or 0)}')
    for metric, key in (('size_bytes', 'total_space'), ('allocated_bytes', 'alloc_space')):
        if number(root.get(key)) is not None:
            lines.append(f'hmlab_zpool_{metric}{tag} {fmt(number(root.get(key)))}')
    unhealthy = [v for v in walk(root) if v is not root and v.get('state') not in (None, 'ONLINE')]
    lines.append(f'hmlab_zpool_unhealthy_devices{tag} {len(unhealthy)}')
    scan = pool.get('scan_stats') or {}
    if str(scan.get('function', '')).upper() == 'SCRUB':
        state = str(scan.get('state', '')).upper()
        lines.append(f'hmlab_zpool_scrub_running{tag} {int(state == "SCANNING")}')
        end = number(scan.get('end_time'))
        if state == 'FINISHED' and end:
            lines.append(f'hmlab_zpool_last_scrub_timestamp_seconds{tag} {fmt(round(end))}')
            lines.append(f'hmlab_zpool_scrub_errors{tag} {fmt(number(scan.get("errors")) or 0)}')
    else:
        lines.append(f'hmlab_zpool_scrub_running{tag} 0')
    if created:
        lines.append(f'hmlab_zpool_created_timestamp_seconds{tag} {fmt(round(created))}')
    return lines


def pool_created(name):
    result = subprocess.run(['zfs', 'get', '-H', '-p', '-o', 'value', 'creation', name],
                            capture_output=True, text=True, timeout=30, check=False)
    return number(result.stdout.strip())


def collect():
    lines = []
    for path in sorted(glob.glob('/dev/nvme[0-9]*n1')):
        device = re.sub(r'n1$', '', os.path.basename(path))
        try:
            lines += nvme_lines(device, run(['smartctl', '-j', '-H', '-A', '-i', path]))
        except (OSError, ValueError, subprocess.SubprocessError):
            lines.append(f'hmlab_nvme_collect_success{labels(device=device)} 0')
    try:
        pools = run(['zpool', 'status', '-j', '--json-int', '-p']).get('pools') or {}
        lines.append('hmlab_zpool_collect_success 1')
        for name, pool in sorted(pools.items()):
            lines += pool_lines(name, pool, pool_created(name))
    except (OSError, ValueError, subprocess.SubprocessError):
        lines.append('hmlab_zpool_collect_success 0')
    lines.append(f'hmlab_disk_health_collected_timestamp_seconds {time.time():.0f}')
    return '\n'.join(lines) + '\n'


def main():
    output = sys.argv[1] if len(sys.argv) > 1 else OUTPUT
    text = collect()
    # Write and rename, so node_exporter never reads a half-written file.
    handle, temporary = tempfile.mkstemp(dir=os.path.dirname(output), prefix='.disk-health.')
    with os.fdopen(handle, 'w') as stream:
        stream.write(text)
    os.chmod(temporary, 0o644)
    os.replace(temporary, output)


if __name__ == '__main__':
    main()
