HMLAB platform backup (taken from Proxmox host hmlab2 / k8s-cp01)
================================================================================
Plan and full rebuild order: odootec-saas-platform repo,
docs/handover/16-external-disk-backup-plan.md

NOT INCLUDED (owner decision): Odoo instances - tenant/project databases,
filestores and their RustFS archives (namespaces hmlab-projects,
hmlab-failover-pilot, hmlab-odoov20-restore), worker VMs 202/203, RustFS VM 204,
CI runner VMs 210/211 (rebuilt by providers/hmlab/ci-runner), Prometheus history.

plain/       readable as is
  hmlab2-inventory.txt           PVE versions, VM configs, storage, disks, network
  k8s-objects-no-secrets.tar.gz  all Kubernetes objects except Secrets (YAML)
  git-mirrors.tar                bare mirrors of the 3 platform repositories
  registry-oci/<repo>/           registry images as OCI layouts (one per repo,
                                 tags inside index.json). Push back with:
                                 skopeo copy --all oci:registry-oci/<repo>:<tag> docker://<registry>/<repo>:<tag>
encrypted/   contain passwords/keys/sessions -> AES-256, see below
  hmlab2-host-config.tar.gz.enc               /etc/pve, network, CI controller config + token
  k8s-cp01-etcd-and-etc-kubernetes.tar.gz.enc etcd snapshot + /etc/kubernetes (PKI, kubeconfigs)
  k8s-secrets-and-helm.tar.gz.enc             Secrets YAML + helm values/manifests per release
  db-platform.pgdump.enc, db-odootec_store.pgdump.enc   pg_dump -Fc (portal, Store)
  db-odootec_billing, db-odootec_demos, db-demos_engine_catalog (.pgdump.enc)   Billing, Demos, demos engine
    (demos_engine_catalog restores into database "platform" of demos-engine-catalog)
  db-*-globals.sql.enc                        pg_dumpall --globals-only (roles)
vm-images/
  vzdump-qemu-201-k8s-cp01-*.vma.zst.enc      control-plane VM (encrypted)
  vzdump-qemu-9000-*.vma.zst                  Ubuntu cloud template (plain)
SHA256SUMS   checksums of every file above

DECRYPT (key is NOT on this disk): the key is the etcd snapshot passphrase,
kept at hmlab2:/root/hmlab-etcd-snapshot.key, in Kubernetes Secret
kube-system/etcd-snapshot-key and in the owner's password manager.
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass file:KEYFILE -in X.enc -out X
VM restore: decrypt the .vma.zst.enc to .vma.zst, then
  qmrestore vzdump-qemu-201-....vma.zst <new-vmid> --storage local-lvm
  (test restores: new VMID and the network link disconnected first)
DB restore: pg_restore -d <db> db-platform.pgdump   (PostgreSQL 18)
etcd restore: etcdutl snapshot restore etcd-snapshot.db --data-dir <dir>
