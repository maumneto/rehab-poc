# Contexto: raiz do repositório (ver infra/docker-compose.yml).
FROM node:22.24.0-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY gateway/package.json gateway/
RUN npm ci --workspace gateway --omit=dev --ignore-scripts && npm cache clean --force

COPY gateway/src gateway/src
COPY gateway/web gateway/web

WORKDIR /app/gateway
USER node
EXPOSE 3000
# Direto no Node, para que o SIGTERM do Docker chegue ao gateway.
CMD ["node", "--import", "tsx", "src/main.ts"]
