# StanforteEdge Web — Vite dev (default) or nginx static build (target: prod)

# ---- dev ---------------------------------------------------------------
FROM node:20-alpine AS dev
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/contract/package.json packages/contract/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/shared/package.json apps/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/desktop/package.json apps/desktop/package.json

RUN pnpm install --frozen-lockfile

# Full source (vite aliases @stanforte/shared -> ../shared/src/index.ts)
COPY packages/contract packages/contract
COPY apps/web apps/web
COPY apps/shared apps/shared

RUN pnpm --filter @stanforte/contract build

EXPOSE 5173
CMD ["pnpm", "--dir", "apps/web", "dev", "--host", "0.0.0.0", "--port", "5173"]

# ---- build -------------------------------------------------------------
FROM node:20-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/contract/package.json packages/contract/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/shared/package.json apps/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/desktop/package.json apps/desktop/package.json

RUN pnpm install --frozen-lockfile

COPY packages/contract packages/contract
COPY apps/web apps/web
COPY apps/shared apps/shared

ARG VITE_API_BASE_URL=/v1
ARG VITE_DOWNLOAD_BASE_URL=/downloads
ARG COMMIT_COUNT=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_DOWNLOAD_BASE_URL=${VITE_DOWNLOAD_BASE_URL} \
    COMMIT_COUNT=${COMMIT_COUNT}

RUN pnpm --filter @stanforte/contract build && pnpm --dir apps/web build

# ---- prod (static nginx) -----------------------------------------------
FROM nginx:1.25-alpine AS prod
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf

# ---- ssr-build ---------------------------------------------------------
FROM node:20-alpine AS ssr-build
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/contract/package.json packages/contract/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/shared/package.json apps/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/desktop/package.json apps/desktop/package.json

RUN pnpm install --frozen-lockfile

COPY packages/contract packages/contract
COPY apps/web apps/web
COPY apps/shared apps/shared

ARG VITE_API_BASE_URL=/v1
ARG VITE_DOWNLOAD_BASE_URL=/downloads
ARG COMMIT_COUNT=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_DOWNLOAD_BASE_URL=${VITE_DOWNLOAD_BASE_URL} \
    COMMIT_COUNT=${COMMIT_COUNT}

RUN pnpm --filter @stanforte/contract build \
    && pnpm --dir apps/web build:ssr \
    && CI=true pnpm install --prod --filter stanforte-web... --frozen-lockfile \
    && test -e apps/web/node_modules/react/package.json

# ---- ssr (production runtime) ------------------------------------------
FROM node:20-alpine AS ssr

WORKDIR /app

ENV NODE_ENV=production \
    PORT=5173

COPY --from=ssr-build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=ssr-build /app/node_modules ./node_modules
COPY --from=ssr-build /app/packages/contract ./packages/contract
COPY --from=ssr-build /app/apps/web/package.json ./apps/web/package.json
COPY --from=ssr-build /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=ssr-build /app/apps/web/dist ./apps/web/dist
COPY --from=ssr-build /app/apps/web/server.mjs ./apps/web/server.mjs

WORKDIR /app/apps/web
USER node
EXPOSE 5173

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:5173/ || exit 1

CMD ["node", "server.mjs"]
