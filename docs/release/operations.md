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

- **Hiện trạng 24/10/2026 (đã kiểm trên VPS):** app Coolify "elimaz-web" chạy riêng, không có sidecar `backup` của `compose.production.yml`, và volume `vjei8prlpaea663dkdakpq1t-elimaz-data` **chưa có** trong `/usr/local/sbin/coolify-volumes-backup.sh` (cron 03:30). Cần chủ duyệt thêm vào.
- Tự động mỗi 24 giờ vào `./backups/<thời điểm>/`, giữ 14 bản. **Chép thêm ra ngoài máy chủ** (bucket/ổ khác) hằng ngày.
- Khôi phục: dừng app → đổi tên volume/thư mục data cũ → `node scripts/restore.mjs backups/<thời điểm> /data` (thư mục đích phải rỗng; sai checksum hoặc integrity → dừng) → khởi động lại → kiểm `/api/health` và một đơn cũ.
- Diễn tập khôi phục trước mở bán và mỗi quý; ghi kết quả vào biên bản.

## Rollback

Mỗi lần push, GitHub Actions chỉ build image khi typecheck, unit test và lint đều qua, rồi gắn hai tag `:latest` và `:<commit sha>`. Trên Coolify: app elimaz-web → Configuration → đổi image tag từ `latest` sang `<sha>` của bản chạy tốt trước đó → Redeploy; sửa xong thì đổi lại `latest`. Docker healthcheck gọi `/api/health?live` (chỉ kiểm ổ dữ liệu), nên Nhanh lỗi không làm container "unhealthy"; `/api/health` đầy đủ vẫn báo `commerce` cho giám sát.

Giữ image trước (`docker image tag`). Lỗi sau triển khai: tạm dừng nhận đơn → chạy lại image cũ với cùng volume → kiểm health. Thay đổi schema SQLite chỉ thêm cột/bảng; nếu phải lùi schema thì khôi phục bản sao lưu trước khi triển khai.

## Nhật ký và dữ liệu cá nhân

Không ghi số điện thoại, địa chỉ, token, mật khẩu hay link xác minh vào log. Next bỏ log request của `/api/auth`, `/tai-khoan`, `/api/admin`. Email lỗi chỉ ghi mã trạng thái nhà cung cấp.
