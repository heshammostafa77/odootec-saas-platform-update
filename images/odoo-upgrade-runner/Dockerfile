# Runner for Odoo's upgrade tool (docs/BRANCH-ODOO-VERSIONS.md, apps/portal/chart/app/upgrade-runner.py).
# The tool needs python3, ssh/ssh-keygen and rsync 3.1+, and checks that psql exists. The runner script and the
# reviewed tool are mounted from ConfigMaps; nothing else is added. Base pinned by digest, the same one the other
# platform images use (Trivy-scanned in CI); Node is removed because nothing here needs it.
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
# ALPINE_MIRROR: set by CI on the Proxmox runners (scripts/ci/hmlab-buildkit-mirror.sh) to the
# runner VM's package cache. Used for this install only; the image keeps the standard repositories.
ARG ALPINE_MIRROR=
RUN sed "s#^https://dl-cdn.alpinelinux.org/alpine#${ALPINE_MIRROR:-https://dl-cdn.alpinelinux.org/alpine}#" \
    /etc/apk/repositories > /tmp/repositories \
  && apk add --no-cache --repositories-file /tmp/repositories python3 openssh-client-default rsync postgresql-client \
  && rm /tmp/repositories \
  && rm -rf /usr/local/lib/node_modules /opt/yarn-v* /usr/local/bin/node /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/include/node
# uid 1000 (the base image's `node` user) has a passwd entry, which OpenSSH needs; the Job runs as 1000.
USER 1000
WORKDIR /work
