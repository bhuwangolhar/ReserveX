# Build from the repository root:  docker build -f apps/api/Dockerfile .

FROM node:26.15.1-slim AS base
# Prisma's migration engine links against OpenSSL, which the slim image does not ship.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

FROM base AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @reservex/api

FROM base AS prod-deps
RUN npm ci --omit=dev -w @reservex/api

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
# Needed at boot by `prisma migrate deploy`.
COPY --from=build --chown=node:node /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY --from=build --chown=node:node /app/apps/api/prisma ./apps/api/prisma

USER node
WORKDIR /app/apps/api
EXPOSE 3000
# Exec form so node is PID 1 and receives SIGTERM directly (npm would not forward it).
CMD ["node", "--enable-source-maps", "dist/main.js"]