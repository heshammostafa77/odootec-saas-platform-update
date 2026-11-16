# Pinned by digest; Dependabot proposes digest updates.
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
WORKDIR /app
COPY package.json package-lock.json ./
# npm, npx, corepack and yarn are only needed for the install step; removing them drops the
# packages they bundle (the source of every HIGH finding in the base image).
RUN npm ci --omit=dev --omit=optional --ignore-scripts \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY main.mjs server.mjs ./
USER 1000:1000
CMD ["node", "/app/main.mjs"]
