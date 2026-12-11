#!/usr/bin/env bash
# Runs ONE suite of the website's e2e (playwright.crm.config.ts) against a real CRM on this Mac, the same steps as
# .github/workflows/crm-integration-e2e.yml but without GitHub (the web repo's hosted runners were blocked by billing,
# 05/12/2026). The CRM runs as docker compose containers of its own project (default "crme2e") on its own ports, so the
# owner's dev stack (5442, 8333, 4190–4197) is never touched. Fresh database per suite, like one workflow job each.
#
#   scripts/crm-e2e-local/run.sh chromium|promo|webkit [spec files…]
#
# Needs: docker (colima), node, the CRM image `crm:e2e` (cd apps/crm && docker build -t crm:e2e .).
set -euo pipefail
SUITE="${1:?suite: chromium|promo|webkit}"; shift || true
WEB="$(cd "$(dirname "$0")/../.." && pwd)"
CRM="${CRM_DIR:-$(cd "$WEB/../crm" && pwd)}"
umask 077 # generated scripts, TLS key and env.sh are for this user only
RUN="${E2E_RUN_DIR:-$HOME/.crm-e2e-run}/$SUITE"; rm -rf "$RUN"; mkdir -p "$RUN/logs"
P="${E2E_PROJECT:-crme2e}"
export CRM_PG_PORT=5742 CRM_S3_PORT=8733 CRM_S3_OFFSITE_PORT=8734 CRM_VALKEY_CACHE_PORT=6790 CRM_VALKEY_GATE_PORT=6791
export CRM_IMAGER_PORT=4793 CRM_JAEGER_UI_PORT=16786 CRM_OTLP_PORT=4718 CRM_API_PORT=4797 CRM_INGEST_PORT=4791
export CRM_FAKECARRIER_PORT=4794 CRM_DEVACCESS_PORT=4795 FILES_PROXY_PORT=8736 CRM_IMAGE=crm:e2e
export CRM_FAKECARRIER_SECRET; CRM_FAKECARRIER_SECRET="$(openssl rand -hex 16)"
STAFF=e2e-owner@elimaz.test
dc() { docker compose -p "$P" -f "$CRM/docker/compose.dev.yml" -f "$WEB/scripts/crm-e2e-local/compose.e2e.yml" \
  --profile valkey --profile imager --profile devaccess --profile fakecarrier --profile app "$@"; }
log() { echo "[$(date +%H:%M:%S)] $*"; }

cleanup_procs() { [ -f "$RUN/files-proxy.pid" ] && kill "$(cat "$RUN/files-proxy.pid")" 2>/dev/null || true; }
trap cleanup_procs EXIT

lsof -ti tcp:4185 2>/dev/null | xargs kill 2>/dev/null || true # a website server of an earlier run
log "stack $P: fresh volumes"
dc down -v --remove-orphans >/dev/null 2>&1 || true
dc up -d --wait postgres seaweedfs seaweedfs-offsite s3-bootstrap s3-imaging valkey-cache valkey-gate imager imager-port devaccess fakecarrier >"$RUN/logs/up-infra.log" 2>&1 \
  || { tail -30 "$RUN/logs/up-infra.log"; exit 1; }

log "migrate, seed-dev, fixture, service key"
dc run --rm crm-migrate >"$RUN/logs/migrate.log" 2>&1 || { tail -20 "$RUN/logs/migrate.log"; exit 1; }
dc run --rm crm-migrate seed-dev "$STAFF" >/dev/null 2>&1
(cd "$WEB" && npx jiti scripts/export-fixture-for-crm.ts --out "$RUN/fixture.json")
seed() {
  dc run --rm -v "$RUN/fixture.json:/fixture.json:ro" crm-migrate seed-web-fixture --file /fixture.json --staff-email "$STAFF" \
    --web-carrier "Hãng giao hàng A" --web-carrier "Hãng giao hàng B" --web-carrier-fee 30000
}
seed | grep '^seed-web-fixture:' || true
perms=web.catalog.read,web.orders.create,web.orders.read,web.orders.cancel,web.requests.write,web.coupons.issue,web.birthdays.write,web.feedback.write,web.shipping.quote,web.flash.buy
out="$(dc run --rm crm-migrate service-key create --staff-email "$STAFF" --name website-e2e-local --perm "$perms" 2>&1)"
KEY="$(grep -oE 'ek_[a-z2-7]{12}_[a-z2-7]{52}' <<<"$out" | head -n1 || true)"; unset out
[ -n "$KEY" ] || { echo "no ek_ key printed"; exit 1; }

log "start worker, ingest, api"
dc up -d --wait crm-worker crm-ingest crm-api >"$RUN/logs/up-app.log" 2>&1 || { tail -30 "$RUN/logs/up-app.log"; exit 1; }
curl -fsS -o /dev/null -w 'api ready: %{http_code}\n' http://127.0.0.1:4797/health/ready

log "https files proxy 127.0.0.1:8736 → SeaweedFS 8733"
TLS="$RUN/files-tls"; mkdir -p "$TLS"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" \
  -keyout "$TLS/key.pem" -out "$TLS/cert.pem" 2>/dev/null
FILES_PROXY_TLS_DIR="$TLS" FILES_PROXY_PORT=8736 FILES_PROXY_UPSTREAM=http://127.0.0.1:8733 \
  FILES_PROXY_ACCESS_KEY=crm-filesync-dev FILES_PROXY_SECRET_KEY=crm-filesync-dev-only-not-a-secret \
  nohup node "$WEB/scripts/crm-e2e-files-proxy.mjs" >"$RUN/logs/files-tls.log" 2>&1 </dev/null &
echo $! >"$RUN/files-proxy.pid"
for _ in $(seq 1 40); do grep -q "crm-e2e-files-proxy: https" "$RUN/logs/files-tls.log" 2>/dev/null && break; sleep 0.25; done
export NODE_EXTRA_CA_CERTS="$TLS/cert.pem"

log "fixture photos through the console API"
(cd "$WEB" && E2E_S3_CONNECT_TO=seaweedfs:8333=127.0.0.1:8733 node scripts/crm-e2e-photos.mjs --file "$RUN/fixture.json" --api http://127.0.0.1:4797 \
  --token-url http://127.0.0.1:4795/token --email "$STAFF" --origin http://localhost:4192)

# Scripts the specs call (CRM_RESEED_CMD, CRM_API_STOP_CMD, CRM_API_START_CMD).
cat >"$RUN/reseed.sh" <<EOS
#!/usr/bin/env bash
set -euo pipefail
export CRM_PG_PORT=$CRM_PG_PORT CRM_S3_PORT=$CRM_S3_PORT CRM_S3_OFFSITE_PORT=$CRM_S3_OFFSITE_PORT CRM_VALKEY_CACHE_PORT=$CRM_VALKEY_CACHE_PORT CRM_VALKEY_GATE_PORT=$CRM_VALKEY_GATE_PORT CRM_IMAGER_PORT=$CRM_IMAGER_PORT CRM_JAEGER_UI_PORT=$CRM_JAEGER_UI_PORT CRM_OTLP_PORT=$CRM_OTLP_PORT CRM_API_PORT=$CRM_API_PORT CRM_INGEST_PORT=$CRM_INGEST_PORT CRM_FAKECARRIER_PORT=$CRM_FAKECARRIER_PORT CRM_DEVACCESS_PORT=$CRM_DEVACCESS_PORT FILES_PROXY_PORT=$FILES_PROXY_PORT CRM_IMAGE=$CRM_IMAGE CRM_FAKECARRIER_SECRET=$CRM_FAKECARRIER_SECRET
docker exec $P-postgres-1 psql -U crm_owner -d crm -qAtc "begin; select set_config('app.tenant_id',(select id::text from platform.tenants limit 1),true); update inventory.stock_reservations set state='released', release_reason='e2e_reset', state_changed_at=now() where state='held'; update inventory.stock_balances set held=0, on_hand=greatest(on_hand-1,0), version=version+1; commit;" >>"$RUN/logs/reseed.log" 2>&1
docker compose -p $P -f "$CRM/docker/compose.dev.yml" -f "$WEB/scripts/crm-e2e-local/compose.e2e.yml" --profile valkey --profile imager --profile devaccess --profile fakecarrier --profile app run --rm -v "$RUN/fixture.json:/fixture.json:ro" crm-migrate seed-web-fixture --file /fixture.json --staff-email "$STAFF" --web-carrier "Hãng giao hàng A" --web-carrier "Hãng giao hàng B" --web-carrier-fee 30000 >>"$RUN/logs/reseed.log" 2>&1
EOS
sed -e 's#run --rm -v .*#stop crm-api >/dev/null 2>\&1#' "$RUN/reseed.sh" >"$RUN/stop-api.sh"
sed -e 's#run --rm -v .*#start crm-api >/dev/null 2>\&1\nfor _ in $(seq 1 90); do curl -fsS -o /dev/null http://127.0.0.1:4797/health/ready 2>/dev/null \&\& exit 0; sleep 1; done; exit 1#' "$RUN/reseed.sh" >"$RUN/start-api.sh"
chmod +x "$RUN"/*.sh

log "next build (production), then playwright suite $SUITE"
export APP_ORIGIN=http://127.0.0.1:4185 COMMERCE_SOURCE=crm CRM_FILES_ORIGIN=https://127.0.0.1:8736 E2E_IMAGES_ALLOW_LOCAL_IP=1
export CRM_API_URL=http://127.0.0.1:4797 CRM_SERVICE_KEY="$KEY" CRM_REQUIRE_IMAGES=1
export CRM_DEVACCESS_TOKEN_URL=http://127.0.0.1:4795/token E2E_CRM_STAFF_EMAIL="$STAFF" CRM_CONSOLE_ORIGIN=http://localhost:4192
export E2E_RESEED_TIMEOUT_MS=240000 E2E_S3_CONNECT_TO=seaweedfs:8333=127.0.0.1:8733 CRM_FAKECARRIER_URL=http://127.0.0.1:4794 CRM_E2E_SUITE="$SUITE" E2E_CRM_FIXTURE_FILE="$RUN/fixture.json"
export CRM_RESEED_CMD="$RUN/reseed.sh" CRM_RUN="$RUN" CRM_API_STOP_CMD="$RUN/stop-api.sh" CRM_API_START_CMD="$RUN/start-api.sh"
export PLAYWRIGHT_PRODUCTION=1 PLAYWRIGHT_JSON_OUTPUT_NAME="$RUN/results.json"
( env | grep -E "^(APP_ORIGIN|COMMERCE_SOURCE|CRM_|E2E_|PLAYWRIGHT_|NODE_EXTRA|FILES_PROXY)" | sed "s/^/export /; s/=/=\"/; s/\$/\"/" ) >"$RUN/env.sh"; chmod 600 "$RUN/env.sh"
cd "$WEB"
npx next build >"$RUN/logs/next-build.log" 2>&1 || { tail -30 "$RUN/logs/next-build.log"; exit 1; }
set +e
npx playwright test -c playwright.crm.config.ts --reporter=list,json --max-failures="${E2E_MAX_FAILURES:-0}" "$@" 2>&1 | tee "$RUN/logs/playwright.log"
code=${PIPESTATUS[0]}
log "suite $SUITE finished, exit $code (results: $RUN/results.json)"
for c in crm-api crm-worker crm-ingest; do dc logs --no-color --tail 120 "$c" >"$RUN/logs/$c.log" 2>&1; done
exit "$code"
