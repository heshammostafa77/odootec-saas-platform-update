FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY next.config.mjs ./
COPY gateway.mjs edge.mjs public-host.mjs ./
COPY app ./app
RUN npm run build

FROM base
ENV GATEWAY_BIND=0.0.0.0 HOSTNAME=0.0.0.0 PORT=3000 NODE_ENV=production
COPY --from=build /app/.next/standalone ./
USER 1001:1001
EXPOSE 3000 18569 18570 8443
CMD ["node", "server.js"]
