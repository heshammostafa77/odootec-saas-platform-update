#!/bin/bash
# External-disk backup of the HMLAB platform (docs/handover/16-external-disk-backup-plan.md).
# Run on k8s-cp01 as ubuntu. Needs: root SSH to hmlab2 (alias "hmlab2"), sudo -n kubectl/helm/crictl,
# GitHub SSH aliases for the mirrors. The disk must already be mounted on hmlab2 at $MNT.
# Odoo instances are excluded by owner decision. Anything with credentials is encrypted with the
# etcd snapshot passphrase (hmlab2:/root/hmlab-etcd-snapshot.key, never copied to the disk).
# No plaintext secret is written to any disk: secrets are staged in /dev/shm (RAM) and streamed.
set -euo pipefail

MNT=${MNT:-/mnt/hmlab-ext}
DAY=${DAY:-$(date -u +%F)}
B="$MNT/HMLAB-backup/$DAY"
SKIP_VM=${SKIP_VM:-0}
SKIP_REGISTRY=${SKIP_REGISTRY:-0}
EXCLUDED_NS='^(hmlab-projects|demos-projects|hmlab-failover-pilot|hmlab-odoov20-restore)$'
K="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf"
H="sudo -n helm --kubeconfig /etc/kubernetes/admin.conf"
KEY=/root/hmlab-etcd-snapshot.key
ENC="openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass file:$KEY"
DEC="openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass file:$KEY"
pve() { ssh -o BatchMode=yes hmlab2 "$@"; }
log() { printf '%s %s\n' "$(date -u +%T)" "$*"; }

# 1. Preflight
[ "$($K config current-context)" = kubernetes-admin@kubernetes ] || { echo "wrong context"; exit 1; }
pve "mountpoint -q $MNT && test -r $KEY" || { echo "disk not mounted at $MNT on hmlab2, or key missing"; exit 1; }
free=$(pve "df --output=avail -B1G $MNT | tail -1" | tr -d ' ')
[ "$free" -ge 50 ] || { echo "only ${free} GiB free on $MNT; need 50"; exit 1; }
pve "test ! -e $B" || { echo "$B already exists; set DAY= to another name"; exit 1; }
pve "mkdir -p $B/plain $B/encrypted $B/vm-images"
log "target hmlab2:$B (${free} GiB free)"

# 2. Host config (encrypted) and inventory (plain)
pve "tar -C / -czf - etc/pve etc/network etc/fstab etc/hosts etc/hostname etc/hmlab-ci var/lib/vz/snippets \
  etc/systemd/system/hmlab-ci-controller.service etc/systemd/system/hmlab-ci-publish-controller.service \
  etc/systemd/system/hmlab-proxmox-exporter.service usr/local/lib/hmlab-ci etc/apt/sources.list.d \
  | $ENC -out $B/encrypted/hmlab2-host-config.tar.gz.enc"
pve "{ pveversion -v; qm list; for v in \$(qm list | awk 'NR>1{print \$1}'); do echo \"## qm config \$v\"; \
  qm config \$v | grep -vE '^(cipassword|sshkeys)'; done; pvesm status; lsblk -o NAME,SIZE,TYPE,TRAN,FSTYPE,LABEL,MOUNTPOINT,MODEL; \
  cat /etc/pve/storage.cfg /etc/network/interfaces; } > $B/plain/hmlab2-inventory.txt 2>/dev/null"
log "host config done"

# 3. etcd snapshot + /etc/kubernetes (encrypted)
C=$(sudo -n crictl ps --name '^etcd$' -q | head -1)
S=/var/lib/etcd/hmlab-ext-snapshot.db
trap 'sudo -n rm -f "$S"' EXIT
sudo -n crictl exec "$C" etcdctl --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/healthcheck-client.crt --key=/etc/kubernetes/pki/etcd/healthcheck-client.key \
  snapshot save "$S" >/dev/null
sudo -n crictl exec "$C" etcdutl snapshot status "$S" -w table | tail -2 | head -1
sudo -n tar -C / -czf - "${S#/}" etc/kubernetes | pve "$ENC -out $B/encrypted/k8s-cp01-etcd-and-etc-kubernetes.tar.gz.enc"
sudo -n rm -f "$S"
log "etcd done"

# 4-5. Kubernetes objects (plain, no Secrets) + Secrets and Helm (encrypted)
W=$(mktemp -d /dev/shm/hmlab-ext.XXXX)
trap 'sudo -n rm -f "$S"; rm -rf "$W"' EXIT
mkdir -p "$W/secret/secrets" "$W/secret/helm" "$W/plain/namespaced" "$W/plain/cluster"
KINDS=$($K api-resources --namespaced=true --verbs=list -o name | grep -vE '^(secrets|events|events.events.k8s.io|pods|endpoints|endpointslices.discovery.k8s.io|replicasets.apps|controllerrevisions.apps|leases.coordination.k8s.io|jobs.batch|pods.metrics.k8s.io|backups.postgresql.cnpg.io)$' | paste -sd, -)
for n in $($K get ns -o jsonpath='{.items[*].metadata.name}' | tr ' ' '\n' | grep -vE "$EXCLUDED_NS"); do
  $K -n "$n" get secrets -o yaml > "$W/secret/secrets/$n.yaml"
  $K -n "$n" get "$KINDS" -o yaml > "$W/plain/namespaced/$n.yaml" 2>/dev/null || true
done
CK=$($K api-resources --namespaced=false --verbs=list -o name | grep -vE '^(componentstatuses|nodes.metrics.k8s.io|tokenreviews|subjectaccessreviews)' | paste -sd, -)
$K get "$CK" -o yaml > "$W/plain/cluster/cluster-scoped.yaml" 2>/dev/null || true
$H list -A -o json | python3 -c 'import sys,json; [print(r["namespace"],r["name"],r["revision"]) for r in json.load(sys.stdin)]' > "$W/plain/helm-releases.txt"
while read -r ns name rev; do
  $H get values --all -o yaml -n "$ns" "$name" > "$W/secret/helm/$ns--$name--r$rev.values.yaml"
  $H get manifest -n "$ns" "$name" > "$W/secret/helm/$ns--$name--r$rev.manifest.yaml"
done < "$W/plain/helm-releases.txt"
echo "excluded namespaces (Odoo instances): hmlab-projects demos-projects hmlab-failover-pilot hmlab-odoov20-restore" > "$W/plain/README.txt"
tar -C "$W/secret" -czf - . | pve "$ENC -out $B/encrypted/k8s-secrets-and-helm.tar.gz.enc"
tar -C "$W/plain" -czf - . | pve "cat > $B/plain/k8s-objects-no-secrets.tar.gz"
rm -rf "$W/secret" "$W/plain"
log "kubernetes objects and helm done"

# 6. Platform databases: pg_dump from each primary (encrypted)
# spec = namespace:cluster:database[:file label]; the label keeps file names unique.
for spec in hmlab-platform:platform-db:platform odootec-store:odootec-store-db:odootec_store \
            odootec-billing:odootec-billing-db:odootec_billing odootec-demos:odootec-demos-db:odootec_demos \
            demos-engine:demos-engine-catalog:platform:demos_engine_catalog; do
  IFS=: read -r ns cl db label <<< "$spec"
  label=${label:-$db}
  pod=$($K -n "$ns" get cluster "$cl" -o jsonpath='{.status.currentPrimary}')
  $K -n "$ns" exec "$pod" -c postgres -- pg_dump -Fc -d "$db" | pve "$ENC -out $B/encrypted/db-$label.pgdump.enc"
  $K -n "$ns" exec "$pod" -c postgres -- pg_dumpall --globals-only | pve "$ENC -out $B/encrypted/db-$label-globals.sql.enc"
  tables=$(pve "$DEC -in $B/encrypted/db-$label.pgdump.enc" | $K -n "$ns" exec -i "$pod" -c postgres -- pg_restore -l -f - | grep -c ' TABLE DATA ' || true)
  [ "$tables" -gt 0 ] || { echo "dump of $label did not read back"; exit 1; }
  log "db $label done ($tables table-data entries)"
done

# 7. Git mirrors (plain)
G=$(mktemp -d /home/ubuntu/work/.hmlab-ext-mirrors.XXXX)
for r in github-odootec-saas:heshammostafa77/odootec-saas-platform github-hmlab-odoo-platform:heshammostafa77/hmlab-odoo-platform \
         github-odoo-kubernetes-platform:heshammostafa77/odoo-kubernetes-platform; do
  git clone -q --mirror "git@$r.git" "$G/${r##*/}.git"
done
tar -C "$G" -cf - . | pve "cat > $B/plain/git-mirrors.tar"
rm -rf "$G"
log "git mirrors done"

# 8. Registry as OCI layouts (plain). The pull credential lives only in hmlab2 RAM (/run) during the copy.
if [ "$SKIP_REGISTRY" != 1 ]; then
  $K -n hmlab-platform get secret hmlab-registry-pull -o jsonpath='{.data.\.dockerconfigjson}' | base64 -d \
    | pve 'umask 077; cat > /run/hmlab-ext-registry-auth.json'
  pve "cat > /run/hmlab-ext-registry.py" < "$(dirname "$0")/registry_tags.py"
  pve "set -uo pipefail; A=/run/hmlab-ext-registry-auth.json; O=$B/plain/registry-oci; mkdir -p \$O; n=0; f=0
    while read -r repo tags; do for t in \$tags; do n=\$((n+1))
      skopeo copy -q --all --preserve-digests --src-authfile \$A docker://registry.dev.odootec.com/\$repo:\$t oci:\$O/\$repo:\$t >/dev/null || { f=\$((f+1)); echo FAIL \$repo:\$t; }
    done; done < <(python3 -I /run/hmlab-ext-registry.py \$A)
    rm -f \$A /run/hmlab-ext-registry.py; echo \"registry: \$((n-f))/\$n tags\"; [ \$f -eq 0 ]"
fi

# 10. VM images: control plane (encrypted, live snapshot) and the cloud template (plain)
if [ "$SKIP_VM" != 1 ]; then
  pve "set -o pipefail; vzdump 201 --mode snapshot --compress zstd --stdout 2>/run/hmlab-ext-vzdump.log \
    | $ENC -out $B/vm-images/vzdump-qemu-201-k8s-cp01-$DAY.vma.zst.enc; grep -E 'Finished|ERROR' /run/hmlab-ext-vzdump.log; rm -f /run/hmlab-ext-vzdump.log"
  pve "vzdump 9000 --mode stop --compress zstd --dumpdir $B/vm-images 2>&1 | grep -E 'Finished|ERROR'"
  pve "set -o pipefail; $DEC -in $B/vm-images/vzdump-qemu-201-k8s-cp01-$DAY.vma.zst.enc | zstd -tq - && zstd -tq $B/vm-images/vzdump-qemu-9000-*.vma.zst"
  log "vm images done and verified"
fi

# 12. Restore notes, checksums, flush
pve "cat > $B/README-RESTORE.txt" < "$(dirname "$0")/README-RESTORE.txt"
pve "cd $B && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS && sync && du -sh $B && df -h $MNT | tail -1"
log "finished: hmlab2:$B. Unmount with: ssh hmlab2 'sync && umount $MNT'"
