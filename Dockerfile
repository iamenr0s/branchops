# syntax=docker/dockerfile:1
# Multi-stage build: deps -> build -> (migrate | runner). The runner holds only Next's standalone output and runs as
# the unprivileged `node` user.
ARG NODE_VERSION=26
ARG PNPM_VERSION=12.23.0

FROM docker.io/library/node:${NODE_VERSION}-slim AS base
ARG PNPM_VERSION
ENV NEXT_TELEMETRY_DISABLED=1
# openssl: required by Prisma's schema engine (migrations). Node 25+ no longer ships Corepack, so install pnpm directly.
# `apt-get upgrade` picks up Debian security fixes the base image has not been rebuilt with yet.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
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
RUN pnpm build

# One-shot: apply migrations, then run the idempotent seed. Used by the `migrate` service in docker-compose.yml.
# Built on `deps`, which already holds the schema, migrations, seed and generated client; the app build is not needed.
# The global npm and pnpm are dropped: nothing runs them here, and they bundle their own (vulnerable) `tar`.
FROM deps AS migrate
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/pnpm /usr/local/bin/pnpx
ENV PATH=/app/node_modules/.bin:$PATH
USER node
CMD ["sh", "-c", "prisma migrate deploy && prisma db seed"]

FROM docker.io/library/node:${NODE_VERSION}-slim AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Debian security fixes, as in `base`; npm is removed because the server never needs it.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "server.js"]
