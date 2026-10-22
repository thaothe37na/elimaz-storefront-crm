# Biên bản nghiệm thu chặng A (staging) — 22/10/2026

Phạm vi: website chạy với dữ liệu test (fixture) và với dữ liệu Nhanh thật ở chế độ **chỉ đọc**. Chưa tạo đơn nào trong CRM (theo yêu cầu người dùng). Không public deploy.

## Kết quả kiểm tra

| Hạng mục | Kết quả |
| --- | --- |
| Unit test (`npm test`) | 134/134 PASS |
| Typecheck, lint, build | PASS |
| E2E mặc định, production build (`PLAYWRIGHT_PRODUCTION=1 npm run test:e2e`) | 75/75 PASS (cờ khuyến mãi tắt) |
| E2E bật khuyến mãi (`npm run test:e2e:promo`) | 4/4 PASS (flash sale, voucher, freeship, thành viên) |
| Safari engine (WebKit, 21/10, theo progress) | iPhone 14 73/73, Desktop Safari 75/75 |
| Bảng màn hình (coverage CSV) | 160 DESIGN_SYNCED, 11 GATED, 10 DEFERRED, 2 TEMPLATE |

Luồng khách vãng lai và khách có tài khoản: Home → PDP → giỏ → đặt hàng → kết quả → theo dõi → hỗ trợ/hủy/đổi đều có e2e (checkout, account, tracking, support, support-reply, engagement).

## Đối chiếu Nhanh thật, chỉ đọc (9b)

Script: `scripts/nhanh-readonly-verify.mjs` (chỉ gọi `product/list`, `promotion/pricelist`, `promotion/batch`).

| Biến thể | Giá web | Giá Nhanh | Tồn web | Tồn Nhanh |
| --- | --- | --- | --- | --- |
| ECV26.002 Đen S | 499.000 | 499.000 | 10 | 10 |
| ECV26.002 Đen M | 499.000 | 499.000 | 19 | 19 |
| ECV26.002 Xanh than S | 499.000 | 499.000 | 10 | 10 |
| ECV26.002 Xanh than M | 499.000 | 499.000 | 12 | 12 |

- Nhanh hiện **không có bảng giá khuyến mãi và không có đợt voucher** → bật cờ khuyến mãi lúc này không hiện gì (đúng thiết kế fail-closed).
- Phí giao thật (`shipping/fee`): SPX, Best Express, Viettel Post cho Phường Láng, Hà Nội.
- Đơn chạy thử `ELIMAZ-23195bff-…`: payload `order/add` lưu tại `.nhanh-live-data/nhanh-dry-run/`, log không có lệnh `order/add`.
- Catalog web chỉ gồm mẫu có ảnh: 73/277 mẫu; danh mục Áo, Quần, Chân váy.

## Giới hạn đã biết

- Chưa tạo đơn thật trong CRM; chưa kiểm VAT/trạng thái 54/56 trên đơn thật.
- Webhook thật cần domain HTTPS (Task 12); hiện chỉ có unit test trùng/sai thứ tự/rate limit/token hết hạn.
- Chưa có: domain, HTTPS, VPS, email gửi thật, backup/restore tự động, giám sát (Task 12).
- Đăng nhập Google/Facebook chờ app credentials; OTP (tra cứu đơn khách vãng lai, xem điểm) chờ nhà cung cấp SMS/Zalo.
- Hóa đơn điện tử: server hỗ trợ (`INVOICE_ENABLED`), form ở checkout chưa làm.
- Đổi hàng và viết đánh giá chưa chạy trên trình duyệt với đơn thật vì cần đơn "Đã giao".
- Tài khoản quản trị `admin` trong `.env.local` chỉ dùng thử local; phải đổi trước khi chạy thật.
- masothue.com ghi tình trạng doanh nghiệp "Tạm ngừng KD có thời hạn" — cần chủ doanh nghiệp xác nhận trước khi bán online.
