# HMLAB node settings

Host files installed by hand on every HMLAB Kubernetes node (`k8s-cp01`, `k8s-w01`, `k8s-w02`).
Nothing applies them automatically: install them on a new or rebuilt node. Not used on DigitalOcean,
where the provider manages node settings.

| File | Installed at | Why |
| --- | --- | --- |
| `99-inotify.conf` | `/etc/sysctl.d/99-inotify.conf` | Ubuntu's default of 128 inotify instances per user ran out: each containerd shim holds about two per pod, so at 54 pods k8s-w02 had root at about 126 and `kubectl logs -f` failed with "too many open files". |

Install or check on one node (live, no reboot or pod restart):

```bash
sudo install -m 0644 providers/hmlab/nodes/99-inotify.conf /etc/sysctl.d/99-inotify.conf
sudo sysctl -p /etc/sysctl.d/99-inotify.conf
sysctl -n fs.inotify.max_user_instances   # 8192
```

Rollback: `sudo rm /etc/sysctl.d/99-inotify.conf && sudo sysctl -w fs.inotify.max_user_instances=128`.
