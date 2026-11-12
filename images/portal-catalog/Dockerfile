FROM node:24-alpine
WORKDIR /opt/portal-catalog
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
WORKDIR /app
USER node
