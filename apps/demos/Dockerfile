# Pinned by digest; Dependabot proposes digest updates.
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
WORKDIR /demos
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5
# npm, npx, corepack and yarn are build tools. The runtime only runs node, so remove them and
# the packages they bundle (the source of every HIGH finding in the base image).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /demos
ENV NODE_ENV=production BIND=0.0.0.0 PORT=4174
COPY --from=build /demos/node_modules ./node_modules
COPY --from=build /demos/dist ./dist
COPY package.json ./
COPY server ./server
COPY db ./db
USER node
EXPOSE 4174
CMD ["node", "server/index.mjs"]
