# ELIMAZ storefront — single-host production image (spec 10: one host writes SQLite on a persistent disk).
# Built on GitHub Actions (.github/workflows/docker.yml) and pulled by Coolify, so the shared VPS never builds.
# better-sqlite3 may have no prebuilt binary for this Node: compile it here (GitHub runner); the runtime stage
# stays slim and only receives the traced files.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
WORKDIR /app
COPY . .
# next.config reads APP_ORIGIN at build time (HSTS only behind HTTPS).
ARG APP_ORIGIN=
ENV NEXT_TELEMETRY_DISABLED=1 APP_ORIGIN=$APP_ORIGIN
RUN NODE_OPTIONS=--max-old-space-size=3072 npx next build --webpack

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=4175 \
	FIXTURE_DATA_DIR=/data AUTH_DATA_DIR=/data NHANH_DATA_DIR=/data
RUN useradd --system --uid 10001 elimaz && mkdir -p /data && chown elimaz /data
# Standalone output: server.js plus only the traced node_modules (≈85 MB instead of ≈1 GB).
COPY --from=build --chown=elimaz /app/.next/standalone ./
COPY --from=build --chown=elimaz /app/.next/static ./.next/static
COPY --from=build --chown=elimaz /app/public ./public
COPY --from=build --chown=elimaz /app/scripts ./scripts
# Optimized-image cache lives on the data volume so it survives redeploys.
RUN rm -rf .next/cache && ln -s /data/next-cache .next/cache
USER elimaz
VOLUME ["/data"]
EXPOSE 4175
HEALTHCHECK --interval=30s --timeout=15s --start-period=60s CMD node -e "fetch('http://127.0.0.1:4175/api/health?live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Secrets live on the data volume (/data/app.env, written on the host), never in git or the image.
CMD ["sh", "-c", "mkdir -p /data/next-cache; set -a; [ -f /data/app.env ] && . /data/app.env; set +a; exec node server.js"]
