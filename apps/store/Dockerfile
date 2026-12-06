# Pinned by digest; Dependabot proposes digest updates.
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS build
WORKDIR /store
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4
# npm, npx, corepack and yarn are build tools. The runtime only runs node, so remove them and
# the packages they bundle (the source of every HIGH finding in the base image).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /store
ENV NODE_ENV=production BIND=0.0.0.0 PORT=4173
COPY --from=build /store/node_modules ./node_modules
COPY --from=build /store/dist ./dist
COPY package.json ./
COPY server ./server
COPY db ./db
USER node
EXPOSE 4173
CMD ["node", "server/index.mjs"]
