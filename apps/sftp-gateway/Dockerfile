# Pinned by digest; Dependabot proposes digest updates.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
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
