# HMLAB CI runners (Proxmox)

Single-use GitHub Actions runners for `ci.yml` on VM 210 (10.0.0.80) on the Proxmox host `hmlab3` (controller on `hmlab2`). Setup,
cost, security and rollback: [docs/PROXMOX-CI-RUNNERS.md](../../../docs/PROXMOX-CI-RUNNERS.md).

| File | Runs on | Purpose |
| --- | --- | --- |
| `create-template.sh` | Proxmox host (root) | Ubuntu 24.04 cloud template, checksum-verified |
| `install-controller.sh` | Proxmox host (root) | user `hmlab-ci`, SSH key, controller service |
| `install-publish-controller.sh`, `hmlab-ci-publish-controller.service` | Proxmox host (root) | on-demand controller for the publishing VM (`ROLE=publish create-vm.sh`) |
| `create-vm.sh` | Proxmox host (root) | clone template 9000 into the CI VM (dry run unless `--apply`) |
| `render-user-data.py` | Proxmox host | cloud-init for the VM (called by `create-vm.sh`) |
| `controller.py`, `hmlab-ci-controller.service` | Proxmox host (`hmlab-ci`) | keeps the runner pool alive with JIT configs |
| `vm/` | CI VM | forced SSH command, per-job runner + Docker daemon, firewall, caching DNS (Unbound), npm/PyPI cache (nginx), local Trivy database and pinned actions (every 6 hours), daily image refresh |
| `tests/` | laptop/CI | offline tests, run by `scripts/check.sh` |
