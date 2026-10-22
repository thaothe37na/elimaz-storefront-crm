# Biên bản nghiệm thu chặng A — website staging (21/10/2026)

**Kết luận:** chặng A (website trên dữ liệu thử, không nhận đơn thật) **đạt về phần mềm**, với các giới hạn ghi ở mục 5. **Chưa** nối Nhanh thật (9b) và **chưa** mở bán (10): cả hai cần chủ doanh nghiệp cho phép và cung cấp tài khoản. Không có lệnh nào gửi tới CRM Nhanh thật.

## 1. Phiên bản và kiểm tra

| Kiểm tra | Kết quả |
|---|---|
| Unit/handler (Vitest) | 127 PASS |
| Typecheck (tsc) | PASS |
| Lint (Biome, bộ luật đã cấu hình) | PASS |
| Production build | PASS (3 cảnh báo tracing có từ trước ở route/auth/read) |
| E2E production Chromium (Playwright + axe) | 75 PASS (`PLAYWRIGHT_PRODUCTION=1`) |
| E2E production WebKit/Safari engine | iPhone 14: 73 PASS · Desktop Safari: 75 PASS (`npm run test:e2e:webkit`, mỗi project một thư mục dữ liệu) |
| Hiệu năng lab mobile | LCP 0,76–1,10 s, CLS ≤ 0,003 (`perf-lab-20261021.json`) |
| Backup → restore | PASS (tests/ops.test.ts: khôi phục đơn, chặn thư mục không rỗng, phát hiện sửa file) |
| Docker image | Build PASS (node:22-alpine, 1,09 GB); container chạy user `elimaz`, `/api/health` = ok, healthcheck healthy |
| Thiết bị thật iOS/Android | **Chưa** kiểm (máy chưa có Xcode cho iOS Simulator); đã kiểm engine Safari qua WebKit |

Mã nguồn: `checkpoint-10.json` (hash từng file `src/`).

## 2. Hành trình đã kiểm (fixture)

Khách vãng lai và đã đăng nhập: Home → danh mục/tìm/lọc → PDP (màu/size, không tự chọn size) → giỏ (sửa, khóa ghi nhiều tab) → checkout (địa chỉ bottom sheet/dropdown, chọn dịch vụ, freeship sau giảm, voucher khi bật) → đặt hàng (khóa chống trùng, mất phản hồi → khôi phục cùng key) → kết quả → trang đơn (trạng thái K07, mã vận đơn, tiến độ) → hỗ trợ (hủy/hỏi/đổi theo dòng, ảnh riêng tư, nhân viên hỏi bổ sung, khách trả lời) → tài khoản (đăng ký/xác minh/đăng nhập/đặt lại/hồ sơ/đơn) → khu quản trị (kết nối, đơn cần kiểm tra, tạm dừng nhận đơn, ẩn sản phẩm, yêu cầu liên hệ/hỗ trợ, nhật ký).

## 3. Thiết kế

`docs/storefront/website-first-screen-coverage.csv`: 183 mục = **136 DESIGN_SYNCED**, 25 DEFERRED, 20 GATED, 2 TEMPLATE, 0 PARTIAL/NOT_STARTED. Mỗi mục DEFERRED/GATED có lý do (pilot hoãn, cần dữ liệu Nhanh thật, cần tài khoản Google/Facebook…).

## 4. Đối chiếu 45 ca SW/RX (09 A02, 11 R07)

Ký hiệu: **W** = đã kiểm phần website bằng test (fixture hoặc Nhanh giả lập theo docs); **N** = cần kiểm với Nhanh thật ở 9b; **V** = cần quyết định/thủ tục vận hành.

| Ca | Phần website | Bằng chứng / còn lại |
|---|---|---|
| SW01 | W | mapping SKU con, không gửi ID cha (nhanh-adapter/nhanh-commerce) · N: import SKU thật |
| SW02 | W | status 2/4/1·3 → bán/hết/ẩn; ẩn thủ công trong /quan-tri · N |
| SW03 | W | gallery theo màu, thiếu ảnh không mượn ảnh · N: ảnh thật |
| SW04 | W | giá VAT mode 1/2, giảm voucher 1 khoản tiền chính xác · N: đọc lại tổng đơn thử |
| SW05 | W | một kho (228219), không cộng kho |
| SW06 | W | thiếu token/kho/business → CRM_UNAVAILABLE, giỏ giữ; cảnh báo token < 30 ngày · N |
| SW07 | W | product-cart, cart-lock, variants |
| SW08 | W | requote/PriceReview, freeship tính lại |
| SW09 | W | order/add 1 lần, status 54, không autoSend/tiền · N: đơn thử |
| SW10 | W | idempotency + appOrderId cố định · N |
| SW11 | W | mất phản hồi → PROCESSING → order/list → ACCEPTED, không gửi key mới · N: mã lỗi trùng |
| SW12 | W | IDEMPOTENCY_CONFLICT, khác phiên 404 |
| SW13 | V/N | bán SKU cuối song song Facebook/web: đo hành vi thật ở 9b |
| SW14 | V/N | tồn quá tuổi: giới hạn SKU pilot đã kiểm |
| SW15 | W | StockIssue hiển thị; nhân viên xử lý trên Nhanh |
| SW16 | W | yêu cầu hủy ≠ kết quả hủy; trạng thái theo nguồn |
| SW17 | W | tracking từ webhook, mã vận đơn · N |
| SW18 | W | webhook xác thực/dedupe/sai thứ tự không lùi trạng thái · N |
| SW19 | W | không có cổng thanh toán |
| SW20 | W | payment chỉ discountAmount/couponCode, không deposit/transfer |
| SW21 | W | không cần payment provider |
| SW22 | W/N | projection cập nhật qua webhook; audit thao tác web |
| SW23 | W | giao/COD/đối soát tách, web không báo nợ |
| SW24 | W | đổi theo dòng/qty, nhân viên xử lý nguồn |
| SW25 | W | mã đơn + SĐT không mở đơn (support/http tests) |
| SW26 | W/V | khôi phục kết quả đặt hàng; khôi phục quyền xem đơn guest **hoãn** (QW07) |
| SW27 | N | nguồn "Website" trong báo cáo Nhanh |
| SW28 | W | dedupe không gọi lại; rate limit Nhanh tôn trọng unlockedAt · N |
| SW29 | W | 6 độ rộng, axe, sheet/sticky không che, mạng lỗi (network.spec) · thiết bị thật chưa |
| SW30 | W | không PII/token trong URL/log, noindex staging, secret chỉ server |
| SW31 | W | backup/restore, tạm dừng nhận đơn, retry không trùng |
| SW32 | V | chuyển CRM riêng: giai đoạn D |
| SW33 | W | voucher/flash/điểm tắt mặc định, không hiện chức năng giả |
| RX01 | W | HomeFlash chỉ khi bật cờ và có chương trình |
| RX02 | W | giá theo SKU, card "Từ…" |
| RX03 | W | giá do server, quote hết hạn ≤ kết thúc flash |
| RX04 | W | tắt khuyến mãi giữa quote và submit → REQUOTE_REQUIRED |
| RX05 | W | intent giữ snapshot giá đã nhận |
| RX06 | W | không giảm hai lần (voucher NO_ELIGIBLE với hàng flash) · N |
| RX07 | W | voucher không cộng flash (notWithSale), affiliate chưa bật |
| RX08 | V | flash chỉ từ bảng giá cấu hình `NHANH_FLASH_PRICE_LIST_IDS`; chống chồng chéo do nhân viên trên Nhanh |
| RX09 | W | submit luôn đọc lại giá/tồn, không dùng cache hiển thị |
| RX10 | W | hết tồn → biến thể hết hàng, không đổi size |
| RX11 | W | responsive/axe, không ép login/thanh toán online |
| RX12 | W | không claim giả (bán chạy/review/giá cũ) |

## 5. Giới hạn đã biết (không chặn chặng A)

- Nhanh thật: chưa bật. Cần xác minh ở 9b: `retailVat`, mã lỗi trùng `appOrderId`, `products[].discount`/`payment.discountAmount` đọc lại khớp tổng, `shipping/fee` với địa chỉ 2 cấp (docs khuyên 3 cấp), trạng thái tạo đơn 54 so với vận hành 56, `usedPoints` (dùng điểm đang bị chặn với Nhanh).
- Fixture chỉ chạy trên localhost; staging công khai cần Nhanh (sau 9b) hoặc truy cập qua tunnel.
- Chưa: thiết bị thật, đăng nhập Google/Facebook thật, email thật (đã có transport, cần khóa), diễn tập khôi phục trên máy chủ thật.
- Lỗi tìm thấy khi chạy WebKit và đã sửa: nút mở dialog không nhận focus khi click trên Safari (trả focus dùng `event.currentTarget`), dãy màu thẻ sản phẩm thiếu `role="group"` (axe), nút liên hệ nổi bị ẩn khi dialog đang đóng (CSS chỉ ẩn khi `data-state="open"`).
- Hoãn theo pilot: khôi phục quyền xem đơn guest bằng OTP.

## 6. Ký duyệt

| Vai trò | Người | Ngày | Ghi chú |
|---|---|---|---|
| Chủ doanh nghiệp | | | Duyệt chặng A, cho phép 9b |
| Vận hành | | | |
