# syntax=docker/dockerfile:1
# Multi-stage build: deps -> build -> (migrate | runner). The runner holds only Next's standalone output and runs as
# the unprivileged `node` user.
ARG NODE_VERSION=26
ARG PNPM_VERSION=12.23.0

FROM docker.io/library/node:${NODE_VERSION}-slim AS base
ARG PNPM_VERSION
ENV NEXT_TELEMETRY_DISABLED=1
# openssl: required by Prisma's schema engine (migrations). Node 25+ no longer ships Corepack, so install pnpm directly.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app

FROM base AS deps
# `postinstall` runs `prisma generate`, which reads the schema and config; it never connects to this URL.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build && chown -R node:node /app

# One-shot: apply migrations, then run the idempotent seed. Used by the `migrate` service in docker-compose.yml.
FROM build AS migrate
USER node
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && pnpm db:seed"]

FROM docker.io/library/node:${NODE_VERSION}-slim AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "server.js"]
