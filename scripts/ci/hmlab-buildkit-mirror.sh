#!/bin/sh
# Proxmox runners only (docs/PROXMOX-CI-RUNNERS.md): point the image builder (BuildKit) at the
# runner VM's Docker Hub pull-through mirror, so base images such as node:24-alpine (57 MB) come
# from the VM's disk instead of over the HMLAB link on every image job. The job's Docker daemon
# already uses the mirror; BuildKit runs in its own container and does not.
#
# BuildKit cannot resolve the name "mirror" (only Docker's resolver in the job network knows it),
# so the address is resolved here and written into the buildkitd configuration. No mirror, no
# configuration: BuildKit then pulls from Docker Hub as before. If the mirror fails during a
# build, BuildKit falls back to Docker Hub by itself. Base images are pinned by digest, so the
# mirror cannot change what is built. Writes the step output "config"; run before
# docker/setup-buildx-action and pass it as buildkitd-config-inline.
#
# It also writes "build-args": ALPINE_MIRROR=http://<address>:8073/alpine when the VM's package
# cache (pkgcache, pkg-cache.conf) is on the job network, else nothing. Dockerfiles that run
# apk add use it, so Alpine packages come from the VM instead of dl-cdn.alpinelinux.org (on
# 2026-11-23 `apk add git` took over 20 minutes from there and the job timed out). apk checks
# the signed index and every package's hash, so the cache cannot change what is installed.
set -eu
pkg=$(getent hosts pkgcache 2>/dev/null | awk 'NR == 1 { print $1 }')
# Only when the cache answers on 8073 (an older pkg-cache.conf has no Alpine server): any HTTP
# answer, even 404, means the server is there.
case "$pkg" in
  *[!0-9.]* | '') pkg= ;;
  *) curl -s -o /dev/null -m 5 "http://$pkg:8073/" || pkg= ;;
esac
case "$pkg" in
  '') echo 'build-args=' >> "$GITHUB_OUTPUT" ;;
  *)
    echo "build-args=ALPINE_MIRROR=http://$pkg:8073/alpine" >> "$GITHUB_OUTPUT"
    echo "Alpine packages through the runner VM's package cache at $pkg:8073" ;;
esac
ip=$(getent hosts mirror 2>/dev/null | awk 'NR == 1 { print $1 }')
case "$ip" in
  *[!0-9.]* | '')
    echo '::notice::No Docker Hub mirror on this runner; base images come from Docker Hub.'
    echo 'config=' >> "$GITHUB_OUTPUT"
    exit 0 ;;
esac
{
  echo 'config<<HMLAB_BUILDKIT_EOF'
  echo '[registry."docker.io"]'
  echo "  mirrors = [\"$ip:5000\"]"
  echo "[registry.\"$ip:5000\"]"
  echo '  http = true'
  echo '  insecure = true'
  echo 'HMLAB_BUILDKIT_EOF'
} >> "$GITHUB_OUTPUT"
echo "Docker Hub base images through the runner VM's mirror at $ip:5000"
