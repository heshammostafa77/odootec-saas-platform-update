#!/usr/bin/env python3
"""Render the cloud-init user data for the HMLAB CI runner VM.

The output carries the VM's SSH host key (so the controller pins it without trust-on-first-use)
and the controller's public key, restricted to the hmlab-ci-launch forced command. It never
contains a GitHub token: the VM only ever receives single-use JIT runner configs.
"""
import argparse
import ipaddress
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
VM = HERE / 'vm'
# Local Unbound address on a dummy interface; containers reach it, unlike 127.0.0.1.
RESOLVER = '169.254.53.53'
WORKFLOWS = HERE.parents[2] / '.github' / 'workflows'
# A pinned action reference: owner/repo[/path]@<40-hex commit>.
PINNED = re.compile(r'^\s*-?\s*uses:\s*["\']?([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)(?:/[^@\s"\']*)?@([0-9a-f]{40})\b', re.M)

SCRIPTS = {
    '/usr/local/sbin/hmlab-ci-launch': 'hmlab-ci-launch',
    '/usr/local/sbin/hmlab-ci-job': 'hmlab-ci-job',
    '/usr/local/sbin/hmlab-ci-refresh': 'hmlab-ci-refresh',
    '/usr/local/sbin/hmlab-ci-cache-refresh': 'hmlab-ci-cache-refresh',
    '/usr/local/sbin/hmlab-ci-prefetch-actions': 'hmlab-ci-prefetch-actions',
    '/usr/local/sbin/hmlab-ci-mirror-check': 'hmlab-ci-mirror-check',
}
FILES = {
    '/etc/systemd/system/hmlab-ci-job@.service': 'hmlab-ci-job@.service',
    '/etc/systemd/system/hmlab-ci-refresh.service': 'hmlab-ci-refresh.service',
    '/etc/systemd/system/hmlab-ci-refresh.timer': 'hmlab-ci-refresh.timer',
    '/etc/systemd/system/hmlab-ci-cache-refresh.service': 'hmlab-ci-cache-refresh.service',
    '/etc/systemd/system/hmlab-ci-cache-refresh.timer': 'hmlab-ci-cache-refresh.timer',
    '/etc/systemd/system/hmlab-ci-mirror-check.service': 'hmlab-ci-mirror-check.service',
    '/etc/systemd/system/hmlab-ci-mirror-check.timer': 'hmlab-ci-mirror-check.timer',
    '/etc/systemd/system/hmlab-ci-firewall.service': 'hmlab-ci-firewall.service',
    '/etc/systemd/system/unbound.service.d/hmlab-ci.conf': 'unbound-hmlab-ci.conf',
    '/etc/hmlab-ci/runner/Dockerfile': 'Dockerfile',
    '/etc/hmlab-ci/runner/git-watchdog': 'git-watchdog',
}
# Files with placeholders.
TEMPLATES = {
    '/etc/hmlab-ci/firewall.nft': 'firewall.nft',
    '/etc/hmlab-ci/vm.env': 'vm.env',
    '/etc/hmlab-ci/pkg-cache.conf': 'pkg-cache.conf',
    '/etc/systemd/system/hmlab-ci-dns.service': 'hmlab-ci-dns.service',
    # Written before the unbound package installs, so it starts with this configuration.
    '/etc/unbound/unbound.conf.d/hmlab-ci.conf': 'unbound.conf',
}
SSHD = """# HMLAB CI runner: only the controller's forced-command key may log in.
PermitRootLogin forced-commands-only
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers root
AllowTcpForwarding no
X11Forwarding no
"""


def ipv4_list(text, kind):
    values = [v.strip() for v in text.split(',') if v.strip()]
    if not values:
        raise ValueError(f'{kind} must list at least one address')
    for value in values:
        ipaddress.IPv4Network(value, strict=False)
    return values


def pinned_actions(workflows=WORKFLOWS):
    """The actions the workflows pin, for hmlab-ci-prefetch-actions (one owner/repo@sha a line)."""
    found = set()
    for path in sorted(workflows.glob('*.y*ml')):
        found |= {f'{name}@{sha}' for name, sha in PINNED.findall(path.read_text())}
    return sorted(found)


def render(args):
    lan = ipv4_list(args.lan, '--lan')
    dns = ipv4_list(args.dns, '--dns')
    controller = str(ipaddress.IPv4Address(args.controller_address))
    for name, value in (('--job-memory', args.job_memory), ('--job-cpus', args.job_cpus),
                        ('--dind-image', args.dind_image), ('--mirror-image', args.mirror_image),
                        ('--pkg-cache-image', args.pkg_cache_image)):
        if not value or any(c.isspace() or c in '"\'$`\\' for c in value):
            raise ValueError(f'{name} has an unsafe value')
    if not 536 <= args.mss <= 1460:
        raise ValueError('--mss must be between 536 and 1460')
    if not re.fullmatch(r'[1-9][0-9]{0,3}[mg]', args.pkg_cache_size):
        raise ValueError('--pkg-cache-size must look like 20g')
    controller_key = pathlib.Path(args.controller_key).read_text().strip()
    if not controller_key.startswith('ssh-ed25519 ') or '\n' in controller_key:
        raise ValueError('--controller-key must be one ssh-ed25519 public key')
    host_private = pathlib.Path(args.host_key).read_text()
    host_public = pathlib.Path(args.host_key + '.pub').read_text().strip()
    if 'PRIVATE KEY' not in host_private or not host_public.startswith('ssh-ed25519 '):
        raise ValueError('--host-key must be an ed25519 private key with its .pub next to it')

    substitutions = {
        '@LAN_CIDRS@': ', '.join(lan),
        '@DNS_SERVERS@': ', '.join(dns),
        '@CONTROLLER_ADDRESS@': controller,
        '@RESOLVER@': RESOLVER,
        '@MSS@': str(args.mss),
        '@DIND_IMAGE@': args.dind_image,
        '@MIRROR_IMAGE@': args.mirror_image,
        '@PKG_CACHE_IMAGE@': args.pkg_cache_image,
        '@PKG_CACHE_SIZE@': args.pkg_cache_size,
        '@JOB_MEMORY@': args.job_memory,
        '@JOB_CPUS@': args.job_cpus,
    }

    def fill(text):
        for key, value in substitutions.items():
            text = text.replace(key, value)
        if re.search(r'@[A-Z_]+@', text):
            raise ValueError('unrendered placeholder')
        return text

    write_files = []
    for target, source in SCRIPTS.items():
        write_files.append({'path': target, 'permissions': '0755', 'content': (VM / source).read_text()})
    for target, source in FILES.items():
        write_files.append({'path': target, 'permissions': '0644', 'content': (VM / source).read_text()})
    for target, source in TEMPLATES.items():
        write_files.append({'path': target, 'permissions': '0644', 'content': fill((VM / source).read_text())})
    # The VM itself asks Unbound first; the configured resolvers answer only if Unbound is down.
    resolv = ''.join(f'nameserver {server}\n' for server in ['127.0.0.1'] + dns[:2])
    write_files += [
        {'path': '/etc/hmlab-ci/resolv.conf', 'permissions': '0644',
         'content': '# Rendered by render-user-data.py.\n' + resolv + 'options timeout:2 attempts:2 edns0\n'},
        # Fallback for connections that still stall on the link's smaller packet size.
        {'path': '/etc/sysctl.d/60-hmlab-ci.conf', 'permissions': '0644',
         'content': '# Rendered by render-user-data.py.\nnet.ipv4.tcp_mtu_probing = 1\n'},
        # Re-render (or copy this file) after workflows change their pinned actions; an action
        # missing from the cache is simply downloaded by the runner.
        {'path': '/etc/hmlab-ci/actions.list', 'permissions': '0644',
         'content': '# Rendered by render-user-data.py from .github/workflows.\n'
                    + ''.join(f'{line}\n' for line in pinned_actions())},
        {'path': '/etc/ssh/sshd_config.d/10-hmlab-ci.conf', 'permissions': '0644', 'content': SSHD},
        {'path': '/root/.ssh/authorized_keys', 'permissions': '0600',
         'content': f'restrict,command="/usr/local/sbin/hmlab-ci-launch" {controller_key}\n'},
    ]
    config = {
        'hostname': args.hostname,
        'manage_etc_hosts': True,
        'users': [],
        'disable_root': False,
        'ssh_pwauth': False,
        'ssh_deletekeys': True,
        # Schema needs a non-empty list; the supplied ed25519 key is kept, nothing else is generated.
        'ssh_genkeytypes': ['ed25519'],
        'ssh_keys': {'ed25519_private': host_private, 'ed25519_public': host_public},
        'package_update': True,
        'package_upgrade': True,
        'packages': ['docker.io', 'docker-buildx', 'nftables', 'qemu-guest-agent', 'unattended-upgrades',
                     'unbound'],
        'write_files': write_files,
        'runcmd': [
            ['systemctl', 'daemon-reload'],
            ['sysctl', '--system'],
            ['systemctl', 'enable', '--now', 'hmlab-ci-firewall.service'],
            ['systemctl', 'enable', '--now', 'hmlab-ci-dns.service'],
            ['systemctl', 'restart', 'unbound'],
            ['ln', '-sf', '/etc/hmlab-ci/resolv.conf', '/etc/resolv.conf'],
            ['systemctl', 'enable', '--now', 'qemu-guest-agent', 'docker'],
            ['systemctl', 'restart', 'ssh'],
            ['systemctl', 'enable', '--now', 'hmlab-ci-refresh.timer'],
            ['systemctl', 'start', '--no-block', 'hmlab-ci-refresh.service'],
            ['systemctl', 'enable', 'hmlab-ci-cache-refresh.timer'],
            ['systemctl', 'start', '--no-block', 'hmlab-ci-cache-refresh.timer'],
            ['systemctl', 'enable', '--now', 'hmlab-ci-mirror-check.timer'],
        ],
    }
    # JSON is valid YAML; it avoids hand-indenting the embedded files.
    return '#cloud-config\n' + json.dumps(config, indent=2) + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--hostname', default='hmlab-ci-runner')
    parser.add_argument('--controller-key', required=True, help='controller SSH public key file')
    parser.add_argument('--controller-address', required=True, help='Proxmox host LAN address allowed to SSH in')
    parser.add_argument('--host-key', required=True, help='VM SSH host private key file (ed25519)')
    parser.add_argument('--lan', required=True, help='comma-separated CIDRs the jobs must not reach')
    parser.add_argument('--dns', required=True, help='comma-separated DNS resolvers the VM may use')
    parser.add_argument('--dind-image', default='docker:29-dind')
    parser.add_argument('--mirror-image', default='registry:3')
    parser.add_argument('--pkg-cache-image', default='nginx:1.28-alpine')
    parser.add_argument('--pkg-cache-size', default='20g', help='npm/PyPI cache limit')
    parser.add_argument('--mss', type=int, default=1452,
                        help='TCP MSS clamp: the internet link MTU (1492 at HMLAB) minus 40')
    parser.add_argument('--job-memory', default='3g')
    parser.add_argument('--job-cpus', default='2')
    parser.add_argument('--output', required=True)
    args = parser.parse_args(argv)
    try:
        text = render(args)
    except (ValueError, OSError) as error:
        print(f'render-user-data: {error}', file=sys.stderr)
        return 2
    out = pathlib.Path(args.output)
    out.touch(mode=0o600, exist_ok=True)
    out.chmod(0o600)
    out.write_text(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
