FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
RUN npm ci
COPY shared shared
COPY api api
RUN npm run build -w api

FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
RUN npm ci --omit=dev --workspace api --include-workspace-root

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist/api ./dist/api
RUN mkdir /data && chown node:node /data
USER node
CMD ["node", "dist/api/api/src/main.js"]
