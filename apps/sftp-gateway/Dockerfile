# Pinned by digest; Dependabot proposes digest updates.
FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54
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
