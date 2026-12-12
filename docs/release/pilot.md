# Bật Nhanh thật (9b) và pilot mở bán (10) — checklist

**Không thực hiện bất kỳ bước nào dưới đây khi chưa có chủ doanh nghiệp cho phép bằng văn bản/tin nhắn.** Website hiện chạy dữ liệu thử; không có lệnh nào tới CRM Nhanh thật. Website không bao giờ sửa/xóa dữ liệu CRM: chỉ đọc và tạo đơn (`order/add`).

## A. Trước khi bật (người dùng chuẩn bị)

- [ ] Domain + VPS theo `operations.md`, `/api/health` = 200 qua HTTPS.
- [ ] `MAIL_*`, `AUTH_SECRET`, `ADMIN_ACCOUNTS`, `ADMIN_SESSION_SECRET`, `SITE_*` (pháp nhân, MST, địa chỉ) đã điền.
- [ ] Google/Facebook (nếu dùng): tạo app, redirect `https://<domain>/api/auth/callback/google|facebook`.
- [ ] Chọn danh sách SKU/kho pilot (đủ ảnh thật từng màu, giá, VAT), hãng giao và tài khoản Best dùng cho web (QW03/QW05/QW08).
- [ ] Người phụ trách đơn nguồn "Website" và đối soát COD (QW09).

## B. Bật kết nối (9b) — chỉ đọc trước

1. Nhanh → Cài đặt Open API → bật. open.nhanh.vn → tạo app (Redirect URL, webhook v3.0, verify token).
2. Điền `NHANH_*` + `COMMERCE_MODE=nhanh`, khởi động lại; mở `/integrations/nhanh/oauth`, chủ doanh nghiệp cấp quyền (Danh sách sản phẩm, đơn hàng, khuyến mãi nếu dùng; kho Elimaz).
3. `/quan-tri` → Kết nối Nhanh: đã kết nối, hạn token, đồng bộ sản phẩm/tồn có thời gian, webhook 0 lỗi.
4. Ẩn các mẫu ngoài danh sách pilot trong `/quan-tri` (Hiển thị sản phẩm). Kiểm ≥ 2 màu × 2 size đúng ảnh/giá/tồn với Nhanh.
5. **Tạm dừng nhận đơn** trong `/quan-tri` cho tới khi đơn thử xong.

## C. Đơn thử (cần cho phép riêng)

1. Mở lại nhận đơn trong cửa sổ thử ngắn; đặt **1 đơn** SKU giá thấp, địa chỉ nội bộ.
2. Trong Nhanh kiểm: trạng thái (54 Mới hay 56), SKU con, giá/VAT/tổng đúng như web, phí ship báo khách, **chưa gửi hãng**, không có tiền cọc/chuyển khoản, nguồn "Website", appOrderId = mã `ELIMAZ-…`.
3. Thử voucher (nếu bật): `payment.discountAmount` + `couponCode` ra đúng tổng.
4. Nhân viên đổi trạng thái → web hiện tiến độ qua webhook. Người dùng tự hủy đơn thử trong Nhanh.
5. Ghi kết quả vào `nhanh-readiness.md`; lệch gì → giữ tạm dừng, sửa, thử lại.

## D. Pilot (10)

- Mở cho nhóm SKU nhỏ và khách mời 1–2 tuần; theo dõi hằng ngày `/quan-tri` (đơn cần kiểm tra, webhook lỗi, yêu cầu hỗ trợ/liên hệ).
- Dừng khẩn cấp: "Tạm dừng nhận đơn". Rollback: image trước + cùng volume (`operations.md`).
- Bỏ `noindex` trong Caddyfile và `DEPLOYMENT_STAGE=live` chỉ sau phê duyệt ra mắt.
- Mở rộng SKU/tính năng (flash sale, voucher, điểm) từng bước bằng cờ `PROMO_*`/`LOYALTY_*`.

## App Nhanh 78607 (đọc ngày 2026-10-21, chỉ xem, không sửa)

- App name "test", trạng thái Đang hoạt động. Đây là app Open API thường, KHÔNG phải sandbox: dữ liệu là của business nào cấp quyền OAuth cho app.
- Redirect URL hiện là `https://vadi.vn/` → phải đổi thành `https://<domain>/integrations/nhanh/oauth` khi có domain HTTPS.
- Webhooks: Đã tắt, verify token và callback URL trống, version 3.0. Khi bật: callback `https://<domain>/integrations/nhanh/webhook`, verify token = `NHANH_WEBHOOK_VERIFY_TOKEN`.
- Cần chủ shop quyết định: cấp quyền bằng business test (nếu Nhanh cấp) hay business thật (cần cho phép rõ ràng — Task 9b).

### Test qua ngrok (2026-10-21)
- open.nhanh.vn từ chối Redirect URL `localhost` (bắt buộc domain https công khai) → dùng tunnel ngrok tới `127.0.0.1:4175`.
- Redirect URL app 78607 = `https://partly-neutral-troll.ngrok-free.app/integrations/nhanh/oauth` (dev domain cố định của tài khoản ngrok). Chạy tunnel: `ngrok http --url=https://partly-neutral-troll.ngrok-free.app 127.0.0.1:4175`, rồi chạy cấu hình `elimaz-storefront-tunnel` (`.claude/launch.json`, đặt sẵn `APP_ORIGIN`). Webhook callback sau này: `https://partly-neutral-troll.ngrok-free.app/integrations/nhanh/webhook`.
- `next.config.ts` có `allowedDevOrigins: ["*.ngrok-free.app"]` (chỉ ảnh hưởng chế độ dev).
- Webhooks vẫn tắt. Chưa cấp quyền OAuth, chưa có `NHANH_*` trong `.env.local` → route OAuth trả 503, không gọi Nhanh.
- Không có sandbox: cấp quyền OAuth = dùng business thật (phải bật "Cho phép kết nối Open API" trong CRM thật). Có thể chỉ tích quyền đọc (sản phẩm, tồn kho) khi cấp quyền. Cần chủ shop cho phép.
- E2E toàn luồng với mock Nhanh (OAuth → đồng bộ → phí giao → voucher → `order/add` → webhook trạng thái/tồn kho): xem `docs/release/nhanh-mock-e2e.md`. `.env.local` đã có `NHANH_APP_ID=78607` + secret key (quyền file 600); vẫn trơ cho tới khi có `NHANH_BUSINESS_ID/DEPOT_ID/SHIP_CONNECTION` và `COMMERCE_MODE=nhanh`.
- Kết nối CRM thật chỉ đọc (2026-10-21): xem `docs/release/nhanh-readonly-trial.md`.
