#!/bin/sh
# E2E trọn luồng trên bản thử đã deploy (tests/e2e-live/full-flow-live.spec.ts), chạy trên chính máy bản thử 13.140.64.56
# (chủ shop 17/12/2026: không chạy trên Mac). Không bao giờ chạy vào web đang bán: playwright.live.config.ts chặn tên miền thật.
#
#   sh scripts/live-e2e-vps.sh <thư mục mã web, git archive của crm/m5> [tệp spec …]
#
# Playwright chạy trong container mcr.microsoft.com/playwright (cùng bản @playwright/test), trên mạng nội bộ crm-thu_default:
# lệnh nhân viên đi qua cổng của bản thử (gateway:8080), kiện giao qua hãng giả (fakecarrier:4194). Vào
# container chỉ có mật khẩu của tài khoản thử "[TEST] E2E web" (tệp chỉ đọc, chủ shop tự ghi), không có khóa nào khác. Chương trình CTV chỉ bật trong lượt chạy, rồi trả lại như cũ (kể cả khi test hỏng):
#   CRM: scripts/live-affiliate-switch.mjs on/off (lưu và trả cài đặt cũ);
#   web (chỉ khi cờ đang tắt): thêm AFFILIATE_ENABLED=1 và khóa cookie mới vào /opt/elimaz-web-thu/data/app.env, khởi động lại elimaz-web-thu;
#        xong chép lại bản app.env đã lưu và khởi động lại.
# Hãng giả của bản thử chỉ biết địa chỉ thử (101 / 10101); test đặt về Thành phố Hà Nội (01) / Phường Cầu Giấy (00166), nối với SPX
# thử. Trong lượt chạy, hai dòng nối tạm Hà Nội → mã thử của hãng giả (tên có "TEST-E2E") để nhân viên giao được qua hãng
# giả; xong thì xóa. SPX thử, SPX thật không bị đụng.
# Lệnh "duyệt hoa hồng ngay" (LIVE_APPROVE_NOW_CMD) của test: container đặt một tệp yêu cầu, máy chủ đưa lịch
# affiliate.approve_due của CRM thử về bây giờ (như CI), không đổi mã CRM.
set -eu
umask 077
SRC=$(cd "${1:?thư mục mã web}" && pwd)
shift
SPECS=${*:-tests/e2e-live/full-flow-live.spec.ts}
IMG=mcr.microsoft.com/playwright:v1.64.1-noble
STAMP=$(date +%Y%m%d-%H%M%S)
RUN=/opt/elimaz-e2e-live/run-$STAMP
# HOST: chỉ máy chủ đọc (bản lưu app.env có khóa dịch vụ), không gắn vào container. SHARED: thư mục container ghi được
# (yêu cầu "duyệt ngay", cài đặt CTV đã lưu); máy chủ không đọc gì từ đó ngoài việc có hay không tệp yêu cầu.
HOST=$RUN/host
SHARED=$RUN/io
APP_ENV=/opt/elimaz-web-thu/data/app.env
PASS=/opt/elimaz-e2e-live/crm-test-pass
[ -s "$PASS" ] || { echo "thiếu $PASS: chủ shop ghi mật khẩu tài khoản thử vào đó trước"; exit 1; }
mkdir -p "$HOST" "$SHARED"
chmod 700 "$RUN" "$HOST" "$SHARED"
echo "lượt chạy: $RUN"

pw() { docker run --rm --name "elimaz-e2e-live-$STAMP" --network crm-thu_default --shm-size=1g \
	-v "$SRC:/w" -v "$SHARED:/shared" -v "$HOST/approve-now.sh:/opt/approve-now.sh:ro" -v "$PASS:/run/crm-test-pass:ro" -w /w \
	-e CRM_STAFF_PASS_FILE=/run/crm-test-pass -e LIVE_QR="${LIVE_QR:-1}" \
	-e LIVE_WEB=https://web.elimaz.com.vn -e CRM_GATEWAY=http://gateway:8080 -e FAKECARRIER_URL=http://fakecarrier:4194 \
	-e LIVE_APPROVE_NOW_CMD=/opt/approve-now.sh -e CI=1 "$IMG" bash -c "$1"; }

web_ready() {
	for _ in $(seq 1 60); do
		[ "$(docker inspect -f '{{.State.Health.Status}}' elimaz-web-thu 2>/dev/null)" = healthy ] && return 0
		sleep 3
	done
	echo "elimaz-web-thu chưa healthy"; return 1
}

PSQL="docker exec crm-thu-postgres-1 psql -U postgres -d crm -v ON_ERROR_STOP=1 -qtAc"
WATCH=""
cleanup() {
	set +e
	$PSQL "DELETE FROM fulfillment.carrier_locations WHERE carrier_key = 'fake' AND carrier_name LIKE '%TEST-E2E%' RETURNING our_code" | tr '\n' ' ' | sed 's/^/hãng giả: bỏ nối tạm /'; echo
	[ -n "$WATCH" ] && kill "$WATCH" 2>/dev/null
	if [ -f "$HOST/app.env.truoc" ]; then
		cp -p "$HOST/app.env.truoc" "$APP_ENV" && docker restart elimaz-web-thu >/dev/null && web_ready && echo "web thử: cờ CTV đã tắt lại"
	fi
	[ -f "$SHARED/affiliate-settings.json" ] && pw "node scripts/live-affiliate-switch.mjs off --state /shared/affiliate-settings.json"
}
trap cleanup EXIT INT TERM

cat >"$HOST/approve-now.sh" <<'EOF'
#!/bin/sh
rm -f /shared/approve-now.done; touch /shared/approve-now.req
for _ in $(seq 1 60); do [ -f /shared/approve-now.done ] && { echo "approve-now: $(cat /shared/approve-now.done)"; exit 0; }; sleep 1; done
echo "approve-now: máy chủ không trả lời"; exit 1
EOF
chmod 755 "$HOST/approve-now.sh"
(
	while :; do
		if [ -f "$SHARED/approve-now.req" ]; then
			rm -f "$SHARED/approve-now.req"
			# Trả lời qua tệp tạm của máy chủ rồi mv (thay đúng tên đó, không đi theo liên kết container đặt sẵn).
			docker exec crm-thu-postgres-1 psql -U postgres -d crm -qtAc \
				"UPDATE platform.schedules SET next_run_at = now() WHERE name = 'affiliate.approve_due' RETURNING name" >"$HOST/approve-now.done" 2>&1
			chmod 644 "$HOST/approve-now.done"
			mv -f "$HOST/approve-now.done" "$SHARED/approve-now.done"
		fi
		sleep 1
	done
) &
WATCH=$!

docker pull -q "$IMG" >/dev/null
# --ignore-scripts: không chạy script cài đặt của gói (bộ test này không cần better-sqlite3 biên dịch; image có sẵn trình duyệt).
pw "npm ci --ignore-scripts --no-audit --no-fund >/shared/npm-ci.log 2>&1 && node scripts/live-affiliate-switch.mjs on --state /shared/affiliate-settings.json"

if grep -q "^AFFILIATE_ENABLED=1" "$APP_ENV"; then
	echo "web thử: cờ CTV đang bật sẵn, giữ nguyên"
else
cp -p "$APP_ENV" "$HOST/app.env.truoc"
cp -p "$APP_ENV" "$APP_ENV.e2e"
{
	grep -vE '^AFFILIATE_(ENABLED|COOKIE_SECRET)=' "$HOST/app.env.truoc"
	echo "AFFILIATE_ENABLED=1"
	echo "AFFILIATE_COOKIE_SECRET=$(openssl rand -hex 24)"
} >"$APP_ENV.e2e"
mv "$APP_ENV.e2e" "$APP_ENV"
docker restart elimaz-web-thu >/dev/null
web_ready
echo "web thử: cờ CTV bật cho lượt chạy"
fi

$PSQL "INSERT INTO fulfillment.carrier_locations (tenant_id, carrier_key, level, our_code, carrier_code, carrier_name, synced_at)
	SELECT tenant_id, 'fake', v.level, v.our, v.code, v.name, now() FROM fulfillment.carrier_locations l,
	(VALUES ('province', '01', '101', 'Hà Nội (TEST-E2E hãng giả)'), ('ward', '00166', '10101', 'Phường Cầu Giấy (TEST-E2E hãng giả)')) AS v(level, our, code, name)
	WHERE l.carrier_key = 'fake' AND l.our_code = '101' ON CONFLICT DO NOTHING RETURNING our_code" | tr '\n' ' ' | sed 's/^/hãng giả: nối tạm /'; echo

START=$(date +%s)
set +e
pw "npx playwright test -c playwright.live.config.ts --project=laptop $SPECS ${LIVE_GREP:+-g \"$LIVE_GREP\"}"
RC=$?
set -e
echo "e2e trọn luồng: mã thoát $RC, $(( $(date +%s) - START )) giây"
exit $RC
