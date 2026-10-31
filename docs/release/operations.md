# Vận hành website ELIMAZ (Task 12)

Trạng thái: **đã chuẩn bị, chưa triển khai**. Chưa có domain, máy chủ, tài khoản email hay quyền Nhanh. Không bật Nhanh thật khi chưa có chủ doanh nghiệp cho phép (Task 9b).

## Kiến trúc

Một máy chủ (VPS Linux, ổ đĩa bền): container `app` (Next.js, cổng 4175) + `caddy` (HTTPS tự động Let's Encrypt) + `backup` (sao lưu hằng ngày). Toàn bộ SQLite và ảnh hỗ trợ nằm trong volume `data` (`/data`). Không dùng chung DB qua mạng, không chạy nhiều bản ghi cùng lúc (spec 10/17).

| File | Việc |
|---|---|
| `Dockerfile` | Build production, chạy user không phải root, healthcheck `/api/health` |
| `compose.production.yml` | app + caddy + backup |
| `Caddyfile` | HTTPS cho `SITE_DOMAIN`, gắn `noindex` khi chưa mở bán |
| `scripts/backup.mjs` / `restore.mjs` | Sao lưu nhất quán (SQLite backup API) + kiểm sha256 + integrity_check |
| `scripts/admin-hash.mjs` | Tạo tài khoản nhân viên cho `ADMIN_ACCOUNTS` |

## Triển khai lần đầu

1. VPS có Docker; trỏ DNS `SITE_DOMAIN` về máy.
2. Tạo `.env.production` từ `.env.example`: `DEPLOYMENT_STAGE=staging` (hoặc `live` sau phê duyệt), `APP_ORIGIN=https://<domain>`, `AUTH_SECRET`, `ADMIN_SESSION_SECRET` (≥32 ký tự ngẫu nhiên), `MAIL_*`, `ADMIN_ACCOUNTS`, thông tin doanh nghiệp `SITE_*`. `COMMERCE_MODE=fixture` cho tới khi Nhanh được bật.
   - Lưu ý: chế độ fixture chỉ chạy trên localhost (chặn `FIXTURE_NOT_ALLOWED`) — staging công khai cần `COMMERCE_MODE=nhanh` (sau 9b) hoặc truy cập qua tunnel/localhost.
3. `SITE_DOMAIN=<domain> docker compose -f compose.production.yml up -d --build`.
4. Kiểm `https://<domain>/api/health` = 200, `/quan-tri` đăng nhập được.

## Hằng ngày

- `/quan-tri`: kết nối Nhanh (hạn token, đồng bộ, webhook lỗi), **Đơn cần kiểm tra** (tìm theo mã đơn `ELIMAZ-…` trong Nhanh, không tạo lại), ẩn/hiện sản phẩm, nhật ký thao tác.
- **Dừng nhận đơn khẩn cấp**: `/quan-tri` → "Tạm dừng nhận đơn" (bắt buộc ghi lý do). Đơn đã gửi vẫn được kiểm tra tiếp; khách thấy thông báo liên hệ hotline/Zalo.
- Token Nhanh hạn 1 năm, không tự gia hạn: khi `/quan-tri` cảnh báo < 30 ngày, chủ doanh nghiệp mở `https://<domain>/integrations/nhanh/oauth` cấp quyền lại.

## Sao lưu và khôi phục

- **Trên Coolify (từ 24/10/2026, mã hoá từ 31/10/2026):** `/usr/local/sbin/elimaz-backup-telegram.sh` (bản gốc: `scripts/vps/elimaz-backup-telegram.sh`), cron `/etc/cron.d/elimaz-backup` lúc 22:40 giờ máy chủ (Europe/Berlin) = 03:40 giờ Việt Nam (04:40 mùa đông). Script chụp SQLite bằng `.backup`, kiểm `integrity_check`, kèm ảnh hỗ trợ (`support-files/`) và ảnh banner (`banner-images/`), **mã hoá bằng age** với khoá công khai `/root/.elimaz-backup.pub`, giữ 14 ngày ở `/root/backups/elimaz-web-volume/*.tar.gz.age` rồi gửi file vào Telegram (bot và chat ghi trong `/root/.elimaz-backup.env`). Khoá bí mật để mở **không bao giờ nằm trên VPS**: chủ shop giữ (`~/Documents/ELIMAZ-khoa-sao-luu/elimaz-backup.key`, chép vào trình quản lý mật khẩu). Thiếu khoá công khai hoặc `age` thì script dừng và báo Telegram, không tạo bản không mã hoá. Không gửi `app.env` và `nhanh-token.json`. Log ở `/var/log/elimaz-backup.log`.
- **Khôi phục (đã diễn tập 31/10/2026 trên VPS: checksum, integrity, số dòng khớp, image live chạy được với dữ liệu khôi phục):** `age -d -i elimaz-backup.key <file>.tar.gz.age | tar -xzf -` → `sha256sum -c SHA256SUMS` → chép vào volume trống, `chown -R 10001` → điền lại `app.env` (giữ một bản mã hoá ở nơi an toàn, backup không có nó) → khởi động → chủ shop cấp lại quyền Nhanh (`/integrations/nhanh/oauth`) → kiểm `/api/health` có `commerce: ok`.

- (Cách triển khai `compose.production.yml`, không dùng trên Coolify) Tự động mỗi 24 giờ vào `./backups/<thời điểm>/`, giữ 14 bản. **Chép thêm ra ngoài máy chủ** (bucket/ổ khác) hằng ngày.
- Khôi phục: dừng app → đổi tên volume/thư mục data cũ → `node scripts/restore.mjs backups/<thời điểm> /data` (thư mục đích phải rỗng; sai checksum hoặc integrity → dừng) → khởi động lại → kiểm `/api/health` và một đơn cũ.
- Diễn tập khôi phục trước mở bán và mỗi quý; ghi kết quả vào biên bản.

## Giám sát và cảnh báo (Telegram, từ 31/10/2026)

- **Lỗi code:** `src/instrumentation.ts` (lỗi máy chủ, promise bị bỏ rơi) và `error.tsx`/`global-error.tsx` → `/api/client-error` (lỗi ở trình duyệt khách) gửi vào nhóm Telegram qua `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` (`/data/app.env`). Chống spam: mỗi loại lỗi/route tối đa 1 tin/10 phút, tổng tối đa 20 tin/giờ; số điện thoại, mã đơn, email bị che.
- **Nghiệp vụ:** đơn web mới, Nhanh đồng bộ lỗi/hồi phục, token Nhanh sắp hết hạn (`src/server/nhanh/alerts.ts`).
- **VPS:** `/usr/local/sbin/elimaz-monitor.sh` (bản gốc `scripts/vps/`), cron 2 phút: web qua Cloudflare, kết nối Nhanh, container web/admin (dừng, unhealthy, tự khởi động lại), ổ đĩa ≥85%, RAM ≤10%, tải CPU, dịch vụ caddy/docker/fail2ban, backup cũ >26 giờ, chứng chỉ HTTPS máy chủ <14 ngày. Báo khi lỗi, nhắc lại mỗi 3 giờ, báo khi ổn lại. Log `/var/log/elimaz-monitor.log`.
- **CSP:** vi phạm Content-Security-Policy → `/api/csp-report` → Telegram (mỗi nguồn 1 lần/ngày).
- **Không tự báo được khi cả VPS chết:** cần uptime check bên ngoài (UptimeRobot) cho `https://elimaz.com.vn/api/health`.

## Bảo mật máy chủ và biên (31/10/2026)

- SSH chỉ bằng key (`/etc/ssh/sshd_config.d/00-elimaz-hardening.conf`: không mật khẩu, root chỉ bằng key), fail2ban jail `sshd` (`/etc/fail2ban/jail.d/elimaz.local`, không chặn mạng Docker/Coolify).
- Caddy: mọi host ELIMAZ đi qua Cloudflare (`elimaz.com.vn`, `www.`, `elimaz.com`, `www.elimaz.com`, `admin.elimaz.com`) dùng snippet `import cloudflare_only` → gọi thẳng IP máy chủ trả 403. Danh sách IP ở `/etc/caddy/cloudflare-ips.caddy`, cập nhật hằng tuần bởi `/usr/local/sbin/cloudflare-ips-refresh.sh` (bản gốc `scripts/vps/`), lỗi hay thay đổi đều báo Telegram. `elimaz.vn` không qua Cloudflare nên không khoá (chỉ chuyển hướng). Đổi tên miền chính: nhớ thêm `import cloudflare_only` và giữ `respond /api/admin/* 404`.
- App: rate limit đăng nhập khách theo `CF-Connecting-IP` (tin được vì origin chỉ nhận Cloudflare).
- CSP: `src/proxy.ts` gắn nonce mỗi trang; `CSP_MODE=report` (mặc định, chỉ báo cáo) → sau vài ngày không có báo cáo lạ thì đặt `CSP_MODE=enforce` trong Coolify và redeploy. `CSP_MODE=off` để tắt khẩn cấp. Luôn bật nền: `object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`.
- `/.well-known/security.txt`: cần `SITE_SECURITY_EMAIL` (hoặc `SITE_EMAIL`) trong env, chưa có thì trả 404.
- CI (`.github/workflows/docker.yml`): thêm job `security` (gitleaks toàn bộ lịch sử, `npm audit --omit=dev --audit-level=high`), action pin theo SHA; Dependabot hằng tuần.

## Rollback

Mỗi lần push, GitHub Actions chỉ build image khi typecheck, unit test và lint đều qua (e2e Playwright chạy ở máy trước khi push, không chạy trên CI vì quá lâu — quyết định của chủ 24/10/2026), rồi gắn hai tag `:latest` và `:<commit sha>`. Trên Coolify: app elimaz-web → Configuration → đổi image tag từ `latest` sang `<sha>` của bản chạy tốt trước đó → Redeploy; sửa xong thì đổi lại `latest`. Docker healthcheck gọi `/api/health?live` (chỉ kiểm ổ dữ liệu), nên Nhanh lỗi không làm container "unhealthy"; `/api/health` đầy đủ vẫn báo `commerce` cho giám sát.

Giữ image trước (`docker image tag`). Lỗi sau triển khai: tạm dừng nhận đơn → chạy lại image cũ với cùng volume → kiểm health. Thay đổi schema SQLite chỉ thêm cột/bảng; nếu phải lùi schema thì khôi phục bản sao lưu trước khi triển khai.

## Nhật ký và dữ liệu cá nhân

Không ghi số điện thoại, địa chỉ, token, mật khẩu hay link xác minh vào log. Next bỏ log request của `/api/auth`, `/tai-khoan`, `/api/admin`. Email lỗi chỉ ghi mã trạng thái nhà cung cấp.

## Đo truy cập (GA4, Microsoft Clarity)

- Bật bằng biến môi trường trong Coolify: `GA_MEASUREMENT_ID` (dạng `G-XXXXXXX`) và/hoặc `CLARITY_PROJECT_ID`, rồi Redeploy. Không đặt = không tải gì, không hiện thanh cookie.
- Khách phải bấm "Chấp nhận tất cả" trên thanh cookie thì công cụ mới tải (Nghị định 13/2023). "Cài đặt cookie" ở chân trang để chọn lại.
- Sự kiện GA4: `view_item`, `add_to_cart`, `view_cart`, `begin_checkout`, `purchase` (một lần mỗi mã đơn); tìm kiếm do GA tự đo qua tham số `q`. Không gửi tên, số điện thoại, địa chỉ, email.
- Kiểm thử: `npx playwright test -c playwright.analytics.config.ts` (mã giả, chặn mọi request ra ngoài).
