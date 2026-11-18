# HMLAB CI runners (Proxmox)

Single-use GitHub Actions runners for `ci.yml` on a VM on the Proxmox host `hmlab`. Setup,
cost, security and rollback: [docs/PROXMOX-CI-RUNNERS.md](../../../docs/PROXMOX-CI-RUNNERS.md).

| File | Runs on | Purpose |
| --- | --- | --- |
| `install-controller.sh` | hmlab (root) | user `hmlab-ci`, SSH key, controller service |
| `create-vm.sh` | hmlab (root) | clone template 9000 into the CI VM (dry run unless `--apply`) |
| `render-user-data.py` | hmlab | cloud-init for the VM (called by `create-vm.sh`) |
| `controller.py`, `hmlab-ci-controller.service` | hmlab (`hmlab-ci`) | keeps the runner pool alive with JIT configs |
| `vm/` | CI VM | forced SSH command, per-job runner + Docker daemon, firewall, daily image refresh |
| `tests/` | laptop/CI | offline tests, run by `scripts/check.sh` |
