FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts
COPY main.mjs server.mjs ./
USER 1000:1000
CMD ["node", "/app/main.mjs"]
