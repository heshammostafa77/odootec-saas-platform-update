FROM node:24-alpine
RUN apk add --no-cache git
WORKDIR /opt/portal-catalog
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
WORKDIR /app
USER node
