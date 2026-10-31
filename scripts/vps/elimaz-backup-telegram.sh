#!/usr/bin/env bash
# ELIMAZ nightly backup (owner request 2026-10-24): consistent SQLite copies + support photos + banner pictures,
# kept 14 days on the VPS and sent to a Telegram chat. Secrets are left out on purpose (app.env, nhanh-token.json).
# Since 2026-10-31 (go-live audit) every archive is encrypted with age before it is stored or sent: customer names,
# phones and addresses must not sit readable in a chat or on disk. The public key is /root/.elimaz-backup.pub; the
# private key never touches the server (the owner keeps it, see ELIMAZ-khoa-sao-luu/DOC-TRUOC.txt).
# Decrypt: age -d -i elimaz-backup.key elimaz-data-<stamp>.tar.gz.age > elimaz-data.tar.gz
# Bot settings live in /root/.elimaz-backup.env (written by the owner, chmod 600):
#   BACKUP_TELEGRAM_BOT_TOKEN=...
#   BACKUP_TELEGRAM_CHAT_ID=...
set -euo pipefail
conf=/root/.elimaz-backup.env
pubkey=/root/.elimaz-backup.pub
# Read, never source: a half-edited file must not break the backup itself.
setting() { [ -f "$conf" ] && sed -n "s/^$1=//p" "$conf" | head -1 | tr -d '\r' || true; }
BACKUP_TELEGRAM_BOT_TOKEN=$(setting BACKUP_TELEGRAM_BOT_TOKEN)
BACKUP_TELEGRAM_CHAT_ID=$(setting BACKUP_TELEGRAM_CHAT_ID)
if ! [[ "$BACKUP_TELEGRAM_BOT_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]+$ && "$BACKUP_TELEGRAM_CHAT_ID" =~ ^-?[0-9]+$ ]]; then
	[ -f "$conf" ] && echo "$(date '+%F %T') [elimaz] $conf has no valid bot token / chat id"
	BACKUP_TELEGRAM_BOT_TOKEN=""
fi
tell() {
	[ -n "${BACKUP_TELEGRAM_BOT_TOKEN:-}" ] || return 0
	curl -fsS -o /dev/null "https://api.telegram.org/bot${BACKUP_TELEGRAM_BOT_TOKEN}/sendMessage" \
		--data-urlencode "chat_id=${BACKUP_TELEGRAM_CHAT_ID}" --data-urlencode "text=$1" || true
}
# Any failure (sqlite, integrity, disk, encryption) is said in the chat, not only in the log.
trap 'echo "$(date "+%F %T") [elimaz] FAILED at line $LINENO"; tell "⛔ Sao lưu ELIMAZ $(date +%F) thất bại (dòng $LINENO). Xem /var/log/elimaz-backup.log trên VPS."' ERR
recipient=$(grep -m1 -E '^age1[0-9a-z]{58}$' "$pubkey" 2>/dev/null || true)
if [ -z "$recipient" ] || ! command -v age >/dev/null; then
	echo "$(date '+%F %T') [elimaz] no age public key ($pubkey) or age missing: nothing written"
	tell "⛔ Sao lưu ELIMAZ $(date +%F) không chạy: thiếu khoá mã hoá $pubkey hoặc chương trình age trên VPS."
	exit 1
fi
VOL=/var/lib/docker/volumes/vjei8prlpaea663dkdakpq1t-elimaz-data/_data
DEST=/root/backups/elimaz-web-volume
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p "$DEST"
chmod 700 "$DEST"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/elimaz-data"
for db in "$VOL"/*.sqlite; do
	sqlite3 "$db" ".backup '$tmp/elimaz-data/$(basename "$db")'"
	[ "$(sqlite3 "$tmp/elimaz-data/$(basename "$db")" 'PRAGMA integrity_check;')" = ok ] || {
		echo "$(date '+%F %T') [elimaz] INTEGRITY FAILED $(basename "$db")"
		exit 1
	}
done
# Sign-in sessions and one-time codes are live credentials: never in an archive that leaves the server.
for t in session verification; do
	for db in "$tmp"/elimaz-data/*.sqlite; do
		if [ -n "$(sqlite3 "$db" "SELECT name FROM sqlite_master WHERE type='table' AND name='$t'")" ]; then
			sqlite3 "$db" "DELETE FROM \"$t\"; VACUUM;"
		fi
	done
done
# Customer support photos and the home banners uploaded in the admin (banner-images/, live since 31/10).
for dir in support-files banner-images; do
	[ -d "$VOL/$dir" ] && cp -a "$VOL/$dir" "$tmp/elimaz-data/"
done
(cd "$tmp/elimaz-data" && sha256sum ./*.sqlite > SHA256SUMS)
out="$DEST/elimaz-data-$STAMP.tar.gz.age"
tar -czf - -C "$tmp" elimaz-data | age -r "$recipient" -o "$out"
chmod 600 "$out"
# Old archives: plain .tar.gz from before 31/10 and encrypted ones, 14 days each.
find "$DEST" \( -name 'elimaz-data-*.tar.gz' -o -name 'elimaz-data-*.tar.gz.age' \) -mtime +14 -delete
size=$(du -h "$out" | cut -f1)
echo "$(date '+%F %T') [elimaz] OK -> $out ($size, encrypted)"

if [ -z "${BACKUP_TELEGRAM_BOT_TOKEN:-}" ]; then
	echo "$(date '+%F %T') [elimaz] Telegram not configured ($conf), kept on VPS only"
	exit 0
fi
bytes=$(stat -c %s "$out")
if [ "$bytes" -gt 49000000 ]; then
	tell "⚠️ Sao lưu ELIMAZ $STAMP quá 49 MB ($size), chỉ giữ trên VPS: $out"
	echo "$(date '+%F %T') [elimaz] too large for Telegram"
	exit 0
fi
curl -fsS -o /dev/null "https://api.telegram.org/bot${BACKUP_TELEGRAM_BOT_TOKEN}/sendDocument" \
	-F "chat_id=${BACKUP_TELEGRAM_CHAT_ID}" \
	-F "caption=💾 Sao lưu ELIMAZ $STAMP ($size, đã mã hoá): đơn hàng, tài khoản, đánh giá, ảnh hỗ trợ, ảnh banner. Mở bằng khoá elimaz-backup.key (age). Không chứa app.env, token Nhanh hay phiên đăng nhập." \
	-F "document=@$out" &&
	echo "$(date '+%F %T') [elimaz] sent to Telegram" ||
	{ echo "$(date '+%F %T') [elimaz] TELEGRAM SEND FAILED (backup kept on VPS)"; tell "⚠️ Sao lưu ELIMAZ $STAMP đã tạo nhưng gửi file vào Telegram lỗi; bản mã hoá vẫn nằm trên VPS."; }
