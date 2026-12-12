#!/usr/bin/env bash
# ELIMAZ server watch (31/10/2026, owner: "lỗi gì về lỗi code, lỗi vps… đều bắn log"). Runs every 2 minutes from
# /etc/cron.d/elimaz-monitor and tells the ELIMAZ Telegram chat (same bot as the backups, /root/.elimaz-backup.env)
# when something goes wrong, again every 3 hours while it stays wrong, and once when it is fine again.
# Code errors inside the web app are reported by the app itself (instrumentation.ts); this covers the machine.
# It cannot report a dead VPS: that needs an outside uptime check (UptimeRobot) on https://elimaz.com.vn/api/health.
set -uo pipefail
conf=/root/.elimaz-backup.env
STATE=/var/lib/elimaz-monitor
REPEAT=$((3 * 3600))
mkdir -p "$STATE"
setting() { [ -f "$conf" ] && sed -n "s/^$1=//p" "$conf" | head -1 | tr -d '\r' || true; }
TOKEN=$(setting BACKUP_TELEGRAM_BOT_TOKEN)
CHAT=$(setting BACKUP_TELEGRAM_CHAT_ID)
send() {
	[ -n "$TOKEN" ] && [ -n "$CHAT" ] || { echo "$(date '+%F %T') no telegram: $1"; return 0; }
	curl -fsS -m 15 -o /dev/null "https://api.telegram.org/bot${TOKEN}/sendMessage" \
		--data-urlencode "chat_id=${CHAT}" --data-urlencode "text=$1" || echo "$(date '+%F %T') telegram send failed"
}
# check <id> <ok 0|1> <problem text> [failures needed before alerting]
check() {
	local id=$1 ok=$2 text=$3 need=${4:-1} f="$STATE/$1" now count since last
	now=$(date +%s)
	if [ "$ok" = 0 ]; then
		# Fine now: say so only if a problem alert went out before.
		if [ -f "$f" ]; then
			read -r since last count <"$f"
			rm -f "$f"
			[ "${last:-0}" -gt 0 ] && send "✅ ELIMAZ ổn lại: $text (lỗi từ $(date -d @"$since" '+%H:%M %d/%m'))"
		fi
		return 0
	fi
	if [ -f "$f" ]; then read -r since last count <"$f"; else since=$now last=0 count=0; fi
	count=$((count + 1))
	if [ "$count" -ge "$need" ] && { [ "$last" = 0 ] || [ $((now - last)) -ge "$REPEAT" ]; }; then
		[ "$last" = 0 ] && send "🚨 ELIMAZ: $text" || send "🚨 ELIMAZ vẫn lỗi: $text (từ $(date -d @"$since" '+%H:%M %d/%m'))"
		last=$now
	fi
	echo "$since $last $count" >"$f"
}
# check() takes 1 for "problem present" and 0 for "fine".

# 1. The shop as visitors reach it (through Cloudflare); two misses in a row before alerting (deploy blips).
health=$(curl -s -m 20 -w '\n%{http_code}' https://elimaz.com.vn/api/health 2>/dev/null || true)
code=$(tail -n1 <<<"$health"); body=$(head -n1 <<<"$health")
# The full /api/health answers 503 when only Nhanh is down; the site itself is down when there is no storage check.
site_bad=1; grep -q '"storage":"ok"' <<<"$body" && site_bad=0
check site "$site_bad" "website elimaz.com.vn không trả lời đúng (HTTP ${code:-000}). Khách có thể không vào được." 2
# 2. Nhanh (orders, stock) as the app sees it.
nhanh_bad=0
if [ "$site_bad" = 0 ] && ! grep -q '"commerce":"ok"' <<<"$body"; then nhanh_bad=1; fi
check nhanh "$nhanh_bad" "web không kết nối được Nhanh ($(grep -oE '"commerce":"[^"]+"' <<<"$body" | cut -d'"' -f4)). Đặt hàng/tồn kho có thể lỗi." 2

# 3. Containers: running and healthy, and not restarting in a loop.
for app in elimaz-web:vjei8prlpaea663dkdakpq1t elimaz-admin:t13ws73vbqytm6aq410p9gfu; do
	name=${app%%:*}; uuid=${app#*:}
	cid=$(docker ps -q --filter "name=^${uuid}" | head -1)
	if [ -z "$cid" ]; then
		check "ctr-$name" 1 "container $name không chạy." 2
		continue
	fi
	hs=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")
	h=0; [ "$hs" = unhealthy ] && h=1
	check "ctr-$name" "$h" "container $name báo unhealthy." 2
	rc=$(docker inspect -f '{{.RestartCount}}' "$cid"); prev=$(cat "$STATE/rc-$cid" 2>/dev/null || echo "$rc")
	echo "$rc" >"$STATE/rc-$cid"
	r=0; [ "$rc" -gt "$prev" ] && r=1
	check "restart-$name" "$r" "container $name vừa tự khởi động lại (lần thứ $rc) – có thể app bị crash hoặc hết RAM."
done
find "$STATE" -name 'rc-*' -mtime +2 -delete 2>/dev/null

# 4. Disk, memory, load.
disk=$(df --output=pcent / | tail -1 | tr -dc 0-9)
check disk "$( [ "$disk" -ge 85 ] && echo 1 || echo 0 )" "ổ đĩa VPS đã dùng ${disk}% (ngưỡng 85%)."
avail=$(awk '/MemAvailable/ {a=$2} /MemTotal/ {t=$2} END {print int(a*100/t)}' /proc/meminfo)
check mem "$( [ "$avail" -le 10 ] && echo 1 || echo 0 )" "RAM VPS chỉ còn ${avail}% trống." 3
cores=$(nproc); load=$(cut -d' ' -f2 /proc/loadavg)
check load "$(awk -v l="$load" -v c="$cores" 'BEGIN {print (l > c * 2) ? 1 : 0}')" "VPS quá tải (load 5 phút $load trên $cores nhân)." 3

# 5. Services the shop depends on.
for svc in caddy docker fail2ban; do
	check "svc-$svc" "$(systemctl is-active --quiet "$svc" && echo 0 || echo 1)" "dịch vụ $svc trên VPS đang dừng."
done

# 6. Nightly backup newer than 26 hours.
newest=$(ls -1t /root/backups/elimaz-web-volume/elimaz-data-* 2>/dev/null | head -1)
age_h=999; [ -n "$newest" ] && age_h=$(( ($(date +%s) - $(stat -c %Y "$newest")) / 3600 ))
check backup "$( [ "$age_h" -gt 26 ] && echo 1 || echo 0 )" "bản sao lưu mới nhất đã cũ ${age_h} giờ (sao lưu đêm có thể đã hỏng)."

# 7. Origin certificate (Caddy, Let's Encrypt) expiring in under 14 days.
end=$(echo | timeout 10 openssl s_client -connect 127.0.0.1:443 -servername elimaz.com.vn 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -n "$end" ]; then
	days=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))
	check cert "$( [ "$days" -lt 14 ] && echo 1 || echo 0 )" "chứng chỉ HTTPS máy chủ elimaz.com.vn còn $days ngày (Caddy không gia hạn được?)."
fi
exit 0
