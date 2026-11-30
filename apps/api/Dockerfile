# StanforteEdge Portal API — multi-stage build (shared by api, migrate, and worker)

# ---- build ---------------------------------------------------------------
FROM node:20-alpine AS build

RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

ENV NODE_OPTIONS=--max-old-space-size=4096

# Workspace manifests + lockfile first for layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/shared/package.json apps/shared/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY packages/contract/package.json packages/contract/package.json

RUN pnpm install --frozen-lockfile

# Source needed to compile @stanforte/contract and apps/api
COPY packages/contract packages/contract
COPY apps/api apps/api

RUN pnpm --filter @stanforte/contract build \
    && pnpm --dir apps/api build \
    && CI=true pnpm install --prod --filter portal-api-fastify... --frozen-lockfile \
    && test -e apps/api/node_modules/pg/package.json

# ---- runner --------------------------------------------------------------
FROM node:20-alpine AS runner

RUN apk add --no-cache chromium nss freetype harfbuzz fontconfig ttf-freefont ca-certificates

WORKDIR /app

COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/contract ./packages/contract
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/path-alias-register.cjs ./apps/api/path-alias-register.cjs
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/drizzle ./apps/api/drizzle
COPY --from=build /app/apps/api/scripts ./apps/api/scripts

RUN mkdir -p /app/apps/api/uploads && chown -R node:node /app/apps/api/uploads

ENV NODE_ENV=production \
    PORT=3000 \
    PDF_BROWSER_PATH=/usr/bin/chromium-browser

WORKDIR /app/apps/api
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/v1/health || exit 1

# Migrations run in the dedicated `migrate` service in production (`node scripts/migrate-locked.cjs`)
CMD ["node", "-r", "./path-alias-register.cjs", "dist/server.js"]
