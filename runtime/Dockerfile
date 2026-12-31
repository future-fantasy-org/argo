FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY config ./config
RUN mkdir /data && chown node:node /data
USER node
ENV ARGO_RUNTIME_HOST=0.0.0.0 ARGO_RUNTIME_PORT=4310 ARGO_RUNTIME_DATA_DIR=/data DSH_HOME=/data/dsh
EXPOSE 4310
CMD ["node", "dist/launcher.js"]
