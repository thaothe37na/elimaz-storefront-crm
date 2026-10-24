#!/usr/bin/env bash
# ELIMAZ nightly backup (owner request 2026-10-24): consistent SQLite copies + support photos, kept 14 days on the
# VPS and sent to a Telegram chat. Secrets are left out on purpose (app.env, nhanh-token.json): they can be
# re-created (env re-entered, Nhanh access granted again) and must never sit in a chat.
# Bot settings live in /root/.elimaz-backup.env (written by the owner, chmod 600):
#   BACKUP_TELEGRAM_BOT_TOKEN=...
#   BACKUP_TELEGRAM_CHAT_ID=...
set -euo pipefail
conf=/root/.elimaz-backup.env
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
# Any failure (sqlite, integrity, disk) is said in the chat, not only in the log.
trap 'echo "$(date "+%F %T") [elimaz] FAILED at line $LINENO"; tell "⛔ Sao lưu ELIMAZ $(date +%F) thất bại (dòng $LINENO). Xem /var/log/elimaz-backup.log trên VPS."' ERR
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
[ -d "$VOL/support-files" ] && cp -a "$VOL/support-files" "$tmp/elimaz-data/"
(cd "$tmp/elimaz-data" && sha256sum ./*.sqlite > SHA256SUMS)
out="$DEST/elimaz-data-$STAMP.tar.gz"
tar -czf "$out" -C "$tmp" elimaz-data
chmod 600 "$out"
find "$DEST" -name 'elimaz-data-*.tar.gz' -mtime +14 -delete
size=$(du -h "$out" | cut -f1)
echo "$(date '+%F %T') [elimaz] OK -> $out ($size)"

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
	-F "caption=💾 Sao lưu ELIMAZ $STAMP ($size): đơn hàng, tài khoản, đánh giá, ảnh hỗ trợ. Không chứa app.env, token Nhanh hay phiên đăng nhập." \
	-F "document=@$out" &&
	echo "$(date '+%F %T') [elimaz] sent to Telegram" ||
	echo "$(date '+%F %T') [elimaz] TELEGRAM SEND FAILED (backup kept on VPS)"
