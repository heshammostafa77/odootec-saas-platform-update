FROM node:24-alpine AS build
WORKDIR /store
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine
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
