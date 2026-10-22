# ELIMAZ storefront — single-host production image (spec 10: one host writes SQLite on a persistent disk).
FROM node:22-alpine AS deps
WORKDIR /app
# better-sqlite3 has no prebuilt musl binary for every arch: compile it.
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
WORKDIR /app
COPY . .
# next.config reads APP_ORIGIN at build time (HSTS only behind HTTPS).
ARG APP_ORIGIN=
ENV NEXT_TELEMETRY_DISABLED=1 APP_ORIGIN=$APP_ORIGIN
# Webpack build with a capped heap: Turbopack's parallel build ran out of memory on the shared VPS (exit 137).
RUN NODE_OPTIONS=--max-old-space-size=1536 npx next build --webpack && npm prune --omit=dev

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 FIXTURE_DATA_DIR=/data AUTH_DATA_DIR=/data NHANH_DATA_DIR=/data
RUN adduser -S -u 10001 elimaz && mkdir -p /data && chown elimaz /data
COPY --from=build --chown=elimaz /app/node_modules ./node_modules
COPY --from=build --chown=elimaz /app/.next ./.next
COPY --from=build --chown=elimaz /app/public ./public
COPY --from=build --chown=elimaz /app/package.json /app/next.config.ts ./
COPY --from=build --chown=elimaz /app/scripts ./scripts
# Optimized product images are cached on the data volume so a redeploy does not re-encode every photo.
RUN rm -rf .next/cache && ln -s /data/next-cache .next/cache
USER elimaz
VOLUME ["/data"]
EXPOSE 4175
HEALTHCHECK --interval=30s --timeout=15s --start-period=60s CMD node -e "fetch('http://127.0.0.1:4175/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Secrets live on the data volume (/data/app.env, written on the host), never in git or the image.
CMD ["sh", "-c", "mkdir -p /data/next-cache; set -a; [ -f /data/app.env ] && . /data/app.env; set +a; exec npx next start --hostname 0.0.0.0 --port 4175"]
