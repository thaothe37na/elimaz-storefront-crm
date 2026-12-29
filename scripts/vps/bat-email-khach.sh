#!/usr/bin/env bash
# Bật email tài khoản khách (xác minh, đặt lại mật khẩu) trên WEB THỬ web.elimaz.com.vn, qua Resend. Chủ shop tự chạy trên
# máy chủ và tự dán khóa; khóa nhập ẩn, không in ra, không vào log, không nằm trong tham số lệnh nào.
#
#   bash bat-email-khach.sh --kiem      chỉ xem còn thiếu gì (chỉ in tên, không in giá trị, không đổi gì)
#   bash bat-email-khach.sh             dán khóa, lưu, khởi động lại web thử, kiểm; hỏng thì trả lại như cũ
#   bash bat-email-khach.sh --bat-ctv   như trên và bật luôn chương trình CTV ở web (AFFILIATE_ENABLED)
#
# Đã có khóa trong máy chủ: bấm Enter để giữ khóa cũ. Không dùng cho web đang bán.
# Tệp cài đặt: chỉ root và tiến trình web (uid trong container) đọc được, vì chính web nạp tệp này lúc khởi động.
set -euo pipefail
set +x
umask 077
APP_ENV=${APP_ENV:-/opt/elimaz-web-thu/data/app.env}
CONTAINER=${CONTAINER:-elimaz-web-thu}
WANT_ORIGIN=${WANT_ORIGIN:-https://web.elimaz.com.vn}
FROM=${MAIL_FROM_NEW:-ELIMAZ <no-reply@mail.elimaz.com.vn>}
KEEP=${KEEP:-/root/elimaz-email-lui}
TRIES=${TRIES:-60}
unset MAIL_API_KEY

say() { printf '%s\n' "$*"; }
die() { printf 'DỪNG: %s\n' "$*" >&2; exit 1; }
ctv=0 only_check=0
for a in "$@"; do
	case $a in
		--kiem) only_check=1 ;;
		--bat-ctv) ctv=1 ;;
		*) die "không hiểu '$a' (dùng --kiem hoặc --bat-ctv)" ;;
	esac
done
[ "$(id -u)" = 0 ] || die "cần chạy bằng root"
[ -f "$APP_ENV" ] && [ ! -L "$APP_ENV" ] || die "không thấy tệp cài đặt $APP_ENV"
docker inspect "$CONTAINER" >/dev/null 2>&1 || die "không thấy container $CONTAINER"

# Cài đặt đúng như web nạp (biến của container, rồi app.env đè lên). Chỉ trả lời có/không, không bao giờ in giá trị.
in_web() { docker exec "$CONTAINER" sh -c 'set -a; [ -f /data/app.env ] && . /data/app.env; set +a; '"$1"; }
has() { in_web "$1" >/dev/null 2>&1; }
line() { if has "$2"; then say "  có      $1"; else say "  THIẾU   $1"; fi; }
report() {
	say "Web thử ($CONTAINER):"
	line "APP_ORIGIN đúng $WANT_ORIGIN" "[ \"\$APP_ORIGIN\" = '$WANT_ORIGIN' ]"
	line "MAIL_PROVIDER" '[ "$MAIL_PROVIDER" = resend ] || [ "$MAIL_PROVIDER" = postmark ]'
	line "MAIL_API_KEY" '[ ${#MAIL_API_KEY} -ge 10 ]'
	line "MAIL_FROM" '[ ${#MAIL_FROM} -ge 3 ]'
	line "AUTH_SECRET (từ 32 ký tự)" '[ ${#AUTH_SECRET} -ge 32 ]'
	line "BIRTHDAY_SCHEDULER=off (không tự gửi mail quà sinh nhật)" '[ "$BIRTHDAY_SCHEDULER" = off ]'
	line "AFFILIATE_ENABLED và khóa cookie CTV" '{ [ "$AFFILIATE_ENABLED" = 1 ] || [ "$AFFILIATE_ENABLED" = true ]; } && [ ${#AFFILIATE_COOKIE_SECRET} -ge 16 ]'
	line "trang /tai-khoan/ctv trong bản web đang chạy" '[ -d /app/.next/server/app/tai-khoan/ctv ]'
	line "bảng tài khoản khách (web tự tạo ở lần đầu bật)" '[ -f /data/customers.sqlite ]'
}
if [ "$only_check" = 1 ]; then report; exit 0; fi
has "[ \"\$APP_ORIGIN\" = '$WANT_ORIGIN' ]" || die "APP_ORIGIN của $CONTAINER không phải $WANT_ORIGIN"
[[ "$FROM" =~ ^[A-Za-z0-9\ ._-]*\<[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\>$ ]] || die "địa chỉ gửi không hợp lệ"

lock=$KEEP/.dang-chay
mkdir -p "$KEEP"; chmod 700 "$KEEP"
mkdir "$lock" 2>/dev/null || die "một lượt khác đang chạy (nếu chắc là không, xóa thư mục $lock)"
tmp="" backup="" changed=0
wait_web() {
	local i
	for ((i = 0; i < TRIES; i++)); do
		[ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null)" = healthy ] && return 0
		sleep "${PAUSE:-3}"
	done
	return 1
}
finish() {
	local rc=$?
	set +e
	trap '' INT TERM HUP
	unset key
	[ -n "$tmp" ] && rm -f "$tmp"
	if [ "$changed" = 1 ]; then
		say "Có lỗi: đang trả lại cài đặt cũ…"
		if cp -p "$backup" "$APP_ENV.lui" && mv -f "$APP_ENV.lui" "$APP_ENV" && docker restart "$CONTAINER" >/dev/null && wait_web; then
			say "Đã trả lại như trước, web thử chạy bình thường."
		else
			say "CHƯA trả lại được. Bản cài đặt cũ: $backup"
		fi
		[ "$rc" = 0 ] && rc=1
	fi
	rmdir "$lock" 2>/dev/null
	exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# 1. Khóa Resend: nhập ẩn từ bàn phím.
key=""
have_key=0; has '[ "$MAIL_PROVIDER" = resend ] && [ ${#MAIL_API_KEY} -ge 10 ]' && have_key=1
[ "$have_key" = 1 ] && say "Máy chủ đã có khóa. Bấm Enter để giữ, hoặc dán khóa mới."
printf 'Dán khóa Resend (bắt đầu bằng re_, không hiện ra màn hình) rồi bấm Enter: '
IFS= read -rs key <"${KEY_FROM:-/dev/tty}" || true
printf '\n'
key=${key//[[:space:]]/}
if [ -z "$key" ] && [ "$have_key" = 1 ]; then
	say "Giữ khóa đang có."
elif ! [[ "$key" =~ ^re_[A-Za-z0-9_-]{16,200}$ ]]; then
	die "khóa không đúng dạng re_…; chưa đổi gì"
else
	# Thử khóa và tên miền gửi bằng hộp thư thử của Resend (không ai nhận). Khóa đi qua stdin, không hiện trong danh sách lệnh.
	code=$(printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -sS -K - -m 20 -o /dev/null -w '%{http_code}' \
		-H 'Content-Type: application/json' -X POST https://api.resend.com/emails \
		--data "{\"from\":\"$FROM\",\"to\":[\"delivered@resend.dev\"],\"subject\":\"ELIMAZ thu ket noi\",\"text\":\"Thu ket noi\"}") || code=000
	case $code in
		200 | 201) say "Khóa dùng được, tên miền gửi đã xác minh." ;;
		401) die "Resend không nhận khóa này (401); chưa đổi gì" ;;
		403) die "Resend từ chối (403): khóa sai hoặc tên miền gửi chưa xác minh xong; chưa đổi gì" ;;
		*) die "chưa thử được khóa với Resend (mã $code); chưa đổi gì" ;;
	esac
fi

# 2. Viết tệp cài đặt mới cạnh tệp cũ rồi thay một lần.
backup=$KEEP/app.env.$(date +%Y%m%d-%H%M%S)
# Giữ nguyên chủ và quyền của tệp cũ để trả lại đúng như trước; thư mục chứa nó chỉ root vào được.
cp -p "$APP_ENV" "$backup"
drop='MAIL_FROM|MAIL_PROVIDER'
[ -n "$key" ] && drop="$drop|MAIL_API_KEY"
add_secret=0; has '[ ${#AUTH_SECRET} -ge 32 ]' || { add_secret=1; drop="$drop|AUTH_SECRET"; }
add_off=0; has '[ -n "$BIRTHDAY_SCHEDULER" ]' || { add_off=1; drop="$drop|BIRTHDAY_SCHEDULER"; }
add_cookie=0
if [ "$ctv" = 1 ]; then
	drop="$drop|AFFILIATE_ENABLED"
	has '[ ${#AFFILIATE_COOKIE_SECRET} -ge 16 ]' || { add_cookie=1; drop="$drop|AFFILIATE_COOKIE_SECRET"; }
fi
tmp=$(mktemp "$(dirname "$APP_ENV")/.app.env.XXXXXX")
{
	grep -vE "^[[:space:]]*(export[[:space:]]+)?($drop)=" "$APP_ENV" || true
	printf '\nMAIL_PROVIDER=resend\n'
	printf "MAIL_FROM='%s'\n" "$FROM"
	[ -z "$key" ] || printf "MAIL_API_KEY='%s'\n" "$key"
	[ "$add_secret" = 0 ] || printf 'AUTH_SECRET=%s\n' "$(openssl rand -hex 32)"
	[ "$add_off" = 0 ] || printf 'BIRTHDAY_SCHEDULER=off\n'
	[ "$ctv" = 0 ] || printf 'AFFILIATE_ENABLED=1\n'
	[ "$add_cookie" = 0 ] || printf 'AFFILIATE_COOKIE_SECRET=%s\n' "$(openssl rand -hex 24)"
} >"$tmp"
unset key
sh -n "$tmp" || die "tệp cài đặt mới không hợp lệ; chưa đổi gì"
web_uid=$(docker exec "$CONTAINER" id -u)
[[ "$web_uid" =~ ^[0-9]+$ ]] || die "không đọc được uid của web; chưa đổi gì"
chown "$web_uid:0" "$tmp"
chmod 400 "$tmp"
changed=1
mv -f "$tmp" "$APP_ENV"
tmp=""

# 3. Khởi động lại rồi kiểm đúng việc: tài khoản khách đã mở và cơ sở dữ liệu tài khoản dựng được.
say "Đang khởi động lại web thử…"
docker restart "$CONTAINER" >/dev/null
wait_web || die "web thử không khỏe lại"
docker exec "$CONTAINER" node -e '
const base = "http://127.0.0.1:" + (process.env.PORT || 4175), o = { redirect: "manual", signal: AbortSignal.timeout(20000) };
(async () => {
	const s = await fetch(base + "/api/auth/get-session", o);
	if (s.status !== 200) throw new Error("tài khoản trả " + s.status);
	const p = await (await fetch(base + "/tai-khoan/dang-ky", o)).text();
	if (p.includes("sắp ra mắt")) throw new Error("trang đăng ký còn đóng");
})().catch((e) => { console.error("Kiểm hỏng:", e.message); process.exit(1); });' || die "tài khoản khách chưa mở được"
changed=0
say ""
report
say ""
say "XONG. Mở $WANT_ORIGIN/tai-khoan/dang-ky và đăng ký thử bằng email của bạn."
say "Bản cài đặt cũ (có khóa, chỉ root đọc): $backup"
