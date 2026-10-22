# Nhanh POS Open API v3 — readiness (Task 9a)

Nguồn: https://developers.nhanh.group/pos/ (đọc 20/10/2026: api-request, access-token, rate-limit, webhooks, model-constant, business/depot, product/list|detail|inventory, shipping/carrier|location|fee, order/add|list, webhooks order/inventory/product). Chưa gọi API thật: OpenAPI trong CRM chưa bật. **Website không sửa/xóa dữ liệu CRM**: client chỉ có các đường dẫn đọc + `order/add`.

## Đã có trong code (chưa nối vào luồng mua)

| File | Việc |
|---|---|
| `src/server/nhanh/config.ts` | Đọc env `NHANH_*`, thiếu thì trả danh sách thiếu (không fallback fixture); lưu token trong `nhanh-token.json` quyền 0600 |
| `src/server/nhanh/client.ts` | POST JSON `https://pos.open.nhanh.vn/v3.0/{path}?appId=&businessId=`, header `Authorization`; allowlist 11 đường dẫn; `code:0` → `errorCode`; khóa theo URL tới `unlockedAt` khi `ERR_429`; mất response `order/add` → `NhanhUnknownOutcome`; phân trang theo `paginator.next`; đổi `accessCode` → token |
| `src/server/nhanh/mapping.ts` | Sản phẩm con: tồn đúng kho, màu/size từ `attributes`, giá theo `priceVatMode`, trạng thái 2/4/1·3, ảnh; trạng thái đơn K07; `shipping/fee` → lựa chọn hãng (type 1/2) + freeship; đọc `order/add`, projection đơn |
| `src/server/nhanh/webhook.ts` + `/integrations/nhanh/webhook` | Kiểm `Authorization` = verify token (so sánh hằng thời gian), đúng businessId, lưu inbox `nhanh.sqlite` chống trùng, trả 200 nhanh |
| `/integrations/nhanh/oauth` | Không có `accessCode`: chuyển sang `nhanh.vn/oauth`; có: đổi token, **từ chối nếu businessId khác cấu hình**, lưu file private |
| `service.ts` | `normalizeNhanhProduct` dùng mapping mới; `toNhanhOrder` gửi `priceVatMode: 1` + giá khách thấy, `discount` theo dòng, SL ≤ 20 |
| `tests/nhanh-adapter.test.ts` | 18 ca với response giả lập theo docs, không gọi mạng |

## Phát hiện từ docs so với spec

1. **`priceVatMode` mặc định = 2 (giá chưa VAT).** Code cũ chặn mọi mode ≠ 1 → có thể khóa toàn catalog. Nay: mode 2 = `retail + retailVat`; thiếu `retailVat` → `INTEGRATION_REVIEW`. Khi gửi đơn dùng `priceVatMode: 1` với giá khách đã thấy để tổng Nhanh = tổng web. **Cần xác minh ở 9b** (đọc lại tổng đơn).
2. **Địa chỉ:** docs khuyên dùng 3 cấp (v1) vì đa số hãng chưa hỗ trợ 2 cấp. Spec/UI đang dùng v2. Cấu hình `NHANH_LOCATION_VERSION` hỗ trợ cả hai; nếu `shipping/fee` v2 không trả dịch vụ cho kho/hãng của ELIMAZ thì phải đổi UI sang 3 cấp.
3. **`order/list` không lọc theo `appOrderId`.** Nhanh chặn trùng theo `appId + appOrderId` ở `order/add`. Khôi phục khi mất response: gửi lại **cùng** `appOrderId` (trùng → đọc theo thời gian tạo + kênh API + so `channel.appOrderId`). Mã lỗi trùng chưa có trong docs → ghi nhận ở 9b.
4. **`customerShipFee` từ `shipping/fee`** chính là "phí ship báo khách" cấu hình trong Nhanh (hiện 30.000đ) → web dùng giá trị này, không hard-code. Freeship: ngưỡng `NHANH_FREE_SHIP_THRESHOLD` (500000) áp trên tiền hàng sau giảm, gửi `customerShipFee: 0`.
5. Tồn: `product/list` `updatedAt` không gồm tồn → dùng webhook `inventoryChange` + `product/inventory` đọc bù. Rate limit mặc định 150 request/30 giây mỗi URL.
6. Token hạn 1 năm, không có refresh; tạo token mới thì token cũ còn 15 phút. Cần cảnh báo trước hạn (Task 11).
7. Webhook chỉ bắn dữ liệu mới sau khi cấp quyền; URL phải HTTPS, trả 200, không redirect; lỗi nhiều → Nhanh tắt webhook/khóa app.

## Đồng bộ và chế độ nhanh (đã nối, chưa gọi thật)

- `store.ts`/`sync.ts`: snapshot `nhanh.sqlite`; lần đầu quét toàn bộ, sau đó theo `updatedAtFrom`; tồn qua `product/inventory`; xử lý webhook inbox; làm mới nền 10 phút/lần.
- `source.ts` + `createCommerce`: `COMMERCE_MODE=nhanh` cần cấu hình + token đúng business + đã đồng bộ ít nhất 1 lần; thiếu → `CRM_UNAVAILABLE`.
- Đặt hàng 2 pha với `appOrderId` cố định; mất phản hồi → PROCESSING → khôi phục từ webhook/`order/list`, gửi lại cùng `appOrderId` sau 2 phút.
- Test: `tests/nhanh-commerce.test.ts` với Nhanh giả lập.

## Còn lại

- Trạng thái đơn công khai ngoài AwaitingConfirmation cho trang theo dõi (Task 7).
- Màn kiểm tra kết nối/hạn token cho người vận hành (Task 11).
- Xác minh với dữ liệu thật ở 9b: `retailVat`, mã lỗi trùng `appOrderId`, kênh bán của đơn API, `shipping/fee` v2.

## Các bước bật (9b, người dùng thực hiện)

1. Nhanh: tài khoản Giám đốc → Cài đặt chung → Cài đặt Open API → bật "Cho phép kết nối Open API".
2. https://open.nhanh.vn: tạo app, Redirect URL = `https://<domain>/integrations/nhanh/oauth`; bật webhooks v3.0, callback `https://<domain>/integrations/nhanh/webhook`, verify token = `NHANH_WEBHOOK_TOKEN`; chọn sự kiện order*, product*, inventoryChange.
3. Env server: `COMMERCE_MODE=nhanh`, `DEPLOYMENT_STAGE=live`, `APP_ORIGIN=https://<domain>`, `NHANH_APP_ID`, `NHANH_BUSINESS_ID=220244`, `NHANH_SECRET_KEY`, `NHANH_DEPOT_ID=228219`, `NHANH_SHIP_CONNECTION=2` (tài khoản riêng của shop), `NHANH_FREE_SHIP_THRESHOLD=500000`, `NHANH_WEBHOOK_TOKEN` (≥ 24 ký tự ngẫu nhiên), tùy chọn `NHANH_LOCATION_VERSION`, `NHANH_SOURCE_NAME`.
4. Mở `https://<domain>/integrations/nhanh/oauth`, đăng nhập Nhanh, chọn quyền: Danh sách sản phẩm, Danh sách đơn hàng, kho Elimaz, vận chuyển.
5. Một đơn thử do người dùng cho phép: kiểm status 54, VAT/tổng, phí, không gửi hãng tự động; người dùng tự xử lý/hủy trong CRM.
