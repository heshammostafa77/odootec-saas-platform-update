# Pinned by digest; Dependabot proposes digest updates.
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4
# ALPINE_MIRROR: set by CI on the Proxmox runners (scripts/ci/hmlab-buildkit-mirror.sh) to the
# runner VM's package cache. Used for this install only; the image keeps the standard repositories.
ARG ALPINE_MIRROR=
RUN sed "s#^https://dl-cdn.alpinelinux.org/alpine#${ALPINE_MIRROR:-https://dl-cdn.alpinelinux.org/alpine}#" \
    /etc/apk/repositories > /tmp/repositories \
  && apk add --no-cache --repositories-file /tmp/repositories git \
  && rm /tmp/repositories
WORKDIR /opt/portal-catalog
COPY package.json package-lock.json ./
# npm, npx, corepack and yarn are only needed for the install step; removing them drops the
# packages they bundle (the source of every HIGH finding in the base image).
RUN npm ci --omit=dev --ignore-scripts \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
USER node
