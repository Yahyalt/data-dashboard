# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/monthly-dashboard/package.json apps/monthly-dashboard/package.json

RUN pnpm install --frozen-lockfile --filter @hse/web...

COPY apps/web apps/web
RUN pnpm --filter @hse/web build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    DB_PATH=/data/hse.sqlite \
    STATIC_DIR=/app/apps/web/dist
WORKDIR /app

COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY apps/api ./apps/api

RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1));"

CMD ["node", "apps/api/src/index.js"]
