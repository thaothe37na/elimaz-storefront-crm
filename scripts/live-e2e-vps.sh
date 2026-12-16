#!/bin/sh
# E2E trọn luồng trên bản thử đã deploy (tests/e2e-live/full-flow-live.spec.ts), chạy trên chính máy bản thử 13.140.64.56
# (chủ shop 17/12/2026: không chạy trên Mac). Không bao giờ chạy vào web đang bán: playwright.live.config.ts chặn tên miền thật.
#
#   sh scripts/live-e2e-vps.sh <thư mục mã web, git archive của crm/m5> [tệp spec …]
#
# Playwright chạy trong container mcr.microsoft.com/playwright (cùng bản @playwright/test), trên mạng nội bộ crm-thu_default:
# lệnh nhân viên đi qua cổng của bản thử (gateway:8080), kiện giao qua hãng giả (fakecarrier:4194). Không có mật khẩu hay
# khóa nào vào container. Chương trình CTV chỉ bật trong lượt chạy, rồi trả lại như cũ (kể cả khi test hỏng):
#   CRM: scripts/live-affiliate-switch.mjs on/off (lưu và trả cài đặt cũ);
#   web: thêm AFFILIATE_ENABLED=1 và khóa cookie mới vào /opt/elimaz-web-thu/data/app.env, khởi động lại elimaz-web-thu;
#        xong chép lại bản app.env đã lưu và khởi động lại.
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
mkdir -p "$HOST" "$SHARED"
chmod 700 "$RUN" "$HOST" "$SHARED"
echo "lượt chạy: $RUN"

pw() { docker run --rm --name "elimaz-e2e-live-$STAMP" --network crm-thu_default --shm-size=1g \
	-v "$SRC:/w" -v "$SHARED:/shared" -v "$HOST/approve-now.sh:/opt/approve-now.sh:ro" -w /w \
	-e LIVE_WEB=https://web.elimaz.com.vn -e CRM_GATEWAY=http://gateway:8080 -e FAKECARRIER_URL=http://fakecarrier:4194 \
	-e LIVE_APPROVE_NOW_CMD=/opt/approve-now.sh -e CI=1 "$IMG" bash -c "$1"; }

web_ready() {
	for _ in $(seq 1 60); do
		[ "$(docker inspect -f '{{.State.Health.Status}}' elimaz-web-thu 2>/dev/null)" = healthy ] && return 0
		sleep 3
	done
	echo "elimaz-web-thu chưa healthy"; return 1
}

WATCH=""
cleanup() {
	set +e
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

START=$(date +%s)
set +e
pw "npx playwright test -c playwright.live.config.ts --project=laptop $SPECS"
RC=$?
set -e
echo "e2e trọn luồng: mã thoát $RC, $(( $(date +%s) - START )) giây"
exit $RC
