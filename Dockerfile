# syntax=docker/dockerfile:1
# Multi-stage build: deps -> build -> (migrate | runner). The runner holds only Next's standalone output and runs as
# the unprivileged `node` user.
ARG PNPM_VERSION=12.23.0

# Pinned by digest (multi-arch index) so a rebuild cannot silently pick up a different image; Renovate moves the
# digest. Every stage starts from this one line.
FROM docker.io/library/node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS node-base

FROM node-base AS base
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

# Only what `prisma migrate deploy` and the seed load, relinked into a fresh node_modules from the store. Pruning
# package.json makes pnpm re-resolve, so the build fails unless every package left has an integrity hash that was
# already in the frozen lockfile: nothing new can come in.
FROM deps AS migrate-deps
RUN export LC_ALL=C && grep -o 'integrity: [^,}]*' pnpm-lock.yaml | sort -u > /tmp/locked \
  && node -e 'const fs = require("fs"), p = JSON.parse(fs.readFileSync("package.json", "utf8"));\
    const keep = ["prisma", "tsx", "dotenv", "@prisma/client", "@prisma/adapter-pg", "pg"];\
    for (const k of ["dependencies", "devDependencies"]) p[k] = Object.fromEntries(Object.entries(p[k]).filter(([n]) => keep.includes(n)));\
    fs.writeFileSync("package.json", JSON.stringify(p, null, 2));' \
  && rm -rf node_modules && pnpm install --prefer-offline --no-frozen-lockfile \
  && grep -o 'integrity: [^,}]*' pnpm-lock.yaml | sort -u | comm -23 - /tmp/locked > /tmp/new \
  && if [ -s /tmp/new ]; then echo "packages outside the frozen lockfile:"; cat /tmp/new; exit 1; fi

# One-shot: apply migrations, then run the idempotent seed. Used by the `migrate` service in docker-compose.yml.
# The global npm and pnpm are dropped: nothing runs them here, and they bundle their own (vulnerable) `tar`.
FROM base AS migrate
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/pnpm /usr/local/bin/pnpx
COPY --from=migrate-deps /app ./
ENV PATH=/app/node_modules/.bin:$PATH
USER node
CMD ["sh", "-c", "prisma migrate deploy && prisma db seed"]

FROM node-base AS runner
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
