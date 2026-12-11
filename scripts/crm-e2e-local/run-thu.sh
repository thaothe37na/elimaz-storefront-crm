#!/usr/bin/env bash
# Runs website e2e specs against the CRM TEST stack on the VPS (crm-thu) through ssh tunnels, so the orders they create
# are visible in the crm-thu console. The VPS has the web fixture seeded (docs: scripts/crm-e2e-local/README in the report).
#   scripts/crm-e2e-local/run-thu.sh tests/e2e/checkout.spec.ts
set -euo pipefail
WEB="$(cd "$(dirname "$0")/../.." && pwd)"
SSH="ssh -o BatchMode=yes root@13.140.64.56"
KEY="$($SSH cat /opt/elimaz-crm-thu/web-service-key.txt)"
RUN="$HOME/.crm-e2e-run/thu"; rm -rf "$RUN"; mkdir -p "$RUN"
pkill -f "ssh .* -L 34190" 2>/dev/null || true
ssh -o BatchMode=yes -f -N -L 34190:127.0.0.1:24190 -L 34195:127.0.0.1:24195 -L 38333:127.0.0.1:28333 root@13.140.64.56
lsof -ti tcp:4185 | xargs kill 2>/dev/null || true
cp ~/.crm-e2e-run/webkit/fixture.json "$RUN/fixture.json"
cat >"$RUN/reseed.sh" <<'EOS'
#!/usr/bin/env bash
set -euo pipefail
ssh -o BatchMode=yes root@13.140.64.56 'docker exec crm-thu-postgres-1 psql -U crm_owner -d crm -qAtc "begin; select set_config($$app.tenant_id$$,(select id::text from platform.tenants order by created_at limit 1),true); update inventory.stock_reservations set state=$$released$$, release_reason=$$e2e_reset$$, state_changed_at=now() where state=$$held$$; update inventory.stock_balances set held=0, on_hand=greatest(on_hand-1,0), version=version+1 where on_hand>0; commit;" >/dev/null 2>&1; cd /opt/elimaz-crm-thu && ./dc.sh run --rm -v /opt/elimaz-crm-thu/web-fixture.json:/fixture.json:ro crm-migrate seed-web-fixture --file /fixture.json --staff-email chu-shop@elimaz.dev --web-carrier "Hãng giao hàng A" --web-carrier "Hãng giao hàng B" --web-carrier-fee 30000 >/dev/null 2>&1'
EOS
chmod +x "$RUN/reseed.sh"
export APP_ORIGIN=http://127.0.0.1:4185 COMMERCE_SOURCE=crm CRM_FILES_ORIGIN=https://files-thu.13-140-64-56.sslip.io CRM_REQUIRE_IMAGES=1
export CRM_API_URL=http://127.0.0.1:34190 CRM_SERVICE_KEY="$KEY" CRM_DEVACCESS_TOKEN_URL=http://127.0.0.1:34195/token
export E2E_CRM_STAFF_EMAIL=chu-shop@elimaz.dev CRM_CONSOLE_ORIGIN=https://crm-thu.13-140-64-56.sslip.io CRM_E2E_SUITE=chromium
export E2E_CRM_FIXTURE_FILE="$RUN/fixture.json" CRM_RESEED_CMD="$RUN/reseed.sh" E2E_RESEED_TIMEOUT_MS=240000
export E2E_S3_CONNECT_TO=seaweedfs:8333=127.0.0.1:38333 PLAYWRIGHT_PRODUCTION=1 PLAYWRIGHT_JSON_OUTPUT_NAME="$RUN/results.json"
cd "$WEB"
npx next build >"$RUN/next-build.log" 2>&1 || { tail -20 "$RUN/next-build.log"; exit 1; }
npx playwright test -c playwright.crm.config.ts --reporter=list,json --retries=1 "$@"
