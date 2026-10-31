# E2E tích hợp Nhanh với mock (2026-10-21)

Mục tiêu: chạy hết luồng website ↔ Nhanh POS v3 **trước khi** cấp quyền CRM thật. Không có lệnh nào gửi tới nhanh.vn thật (`live_CRM_calls = 0`).

## Vì sao dùng mock
- Nhanh không có sandbox. App 78607 chỉ là thông tin app; dữ liệu thuộc doanh nghiệp nào cấp quyền OAuth cho app.
- Cấp quyền bằng doanh nghiệp thật = đọc/ghi CRM thật → cần chủ shop cho phép riêng.
- `scripts/nhanh-mock.mjs` trả đúng định dạng tài liệu POS v3 (envelope `code/data/paginator`, `Authorization` = accessToken, `appId/businessId` trên URL, `order/add` chặn trùng `appOrderId`, webhook `Authorization` = verify token).

## Cách chạy
1. `ngrok http --url=https://partly-neutral-troll.ngrok-free.app 127.0.0.1:4175`
2. Chạy cấu hình `nhanh-mock` (cổng 4199; **không dùng 4190** — `fetch` của Node chặn cổng này).
3. Chạy cấu hình `elimaz-storefront-nhanh-mock` (COMMERCE_MODE=nhanh, NHANH_BASE_URL=mock, dữ liệu riêng `.nhanh-mock-data/`, secret giả — secret thật trong `.env.local` không bị gửi đi).
4. Cấp quyền giả: trong cùng một trình duyệt, mở `https://partly-neutral-troll.ngrok-free.app/integrations/nhanh/oauth` trước (đặt cookie state, có hạn 10 phút, dùng một lần; bỏ qua trang nhanh.vn), rồi mở `…/integrations/nhanh/oauth?accessCode=MOCK-ACCESS-CODE`. Mở thẳng link có accessCode mà chưa bắt đầu sẽ bị từ chối (400).
5. Điều khiển mock: `POST localhost:4199/mock/order-status {"id":9001,"status":59|60}`, `POST localhost:4199/mock/inventory {"productId":…, "available":…}`, `GET localhost:4199/mock/state`.

## Kết quả
| Bước | Kết quả |
|---|---|
| Trước OAuth | Catalog trả `CRM_UNAVAILABLE` (fail-closed, không lấy dữ liệu thử) ✅ |
| OAuth bắt đầu | 302 → `https://nhanh.vn/oauth?appId=78607&returnLink=…/integrations/nhanh/oauth` ✅ |
| OAuth sai mã / đúng mã | 502 / 200, token lưu `nhanh-token.json` quyền 600 ✅ |
| Đồng bộ | `product/category`, `business/depot`, `product/list`, `product/inventory` → 6 sản phẩm, giá 499.000 đ (retail+VAT), màu/size đúng ✅ |
| Địa chỉ | `shipping/location` CITY → WARD (v2) ✅ |
| Phí giao | `shipping/fee` → Best Express 25.000 đ, dịch vụ thứ 2 32.000 đ ✅ |
| Voucher WEB50 | `promotion/batch` → `couponcode` → `couponproduct`; −50.000 đ ✅ (sau khi sửa lỗi 1) |
| Đặt hàng | `order/add`: giá 499.000 `priceVatMode:1`, `payment {discountAmount:50000, discountType:"cash", couponCode:"WEB50"}`, `channel.appOrderId=ELIMAZ-…`, tổng 474.000 đ ✅ |
| Trang kết quả | "Đơn ELIMAZ-… đã được tiếp nhận", giỏ được xoá ✅ (sau khi sửa lỗi 2) |
| Webhook token sai | 401 ✅ |
| Webhook `orderUpdate` 59 → 60 | Đơn chuyển InTransit (BE9001) → Delivered, có deliveredAt; trang `/don-hang/…` hiển thị "Đơn hàng đã giao" ✅ |
| Webhook `inventoryChange` | Size L về 0 trên website ✅ |

## Lỗi tìm ra và đã sửa
1. **Voucher luôn bị từ chối ở chế độ Nhanh** (nút "Áp dụng", giá flash ở API engagement): `registerPromotionSource` không bao giờ được gọi → nguồn rỗng. Sửa: engagement dùng `createCommerce().promotions()` — cùng nguồn với quote/checkout. Bỏ registry thừa. Test: `nhanh-commerce.test.ts`.
2. **Trang kết quả đặt hàng không bao giờ báo thành công ở chế độ Nhanh**: `CheckoutResult` chỉ chấp nhận `TEST-INTENT-…` (fixture); Nhanh dùng `INTENT-…`. Sửa regex.
3. **Khách vãng lai không đặt được hàng nếu cấu hình mail tài khoản thiếu trên domain https**: `getVerifiedCustomer` dựng cả hệ thống đăng nhập cho mọi request → `AUTH_LIVE_CONFIG_REQUIRED` → 500. Sửa: không có cookie phiên thì trả `null` ngay. Trang tài khoản vẫn báo lỗi rõ nếu thiếu cấu hình.
4. **Lỗi 500 không để lại log**: `commerce/http.ts` nay ghi `console.error` kèm `requestId` cho lỗi ngoài dự kiến (trình duyệt vẫn chỉ thấy mã chung).
5. **Mã yêu cầu hỗ trợ có chữ `TEST-`** ở mọi chế độ → đổi thành `REQ-…`.

## Ghi chú
- Mock không tự bắn `inventoryChange` sau `order/add` (Nhanh thật có bắn); tồn kho size đã bán cập nhật ở lần đồng bộ catalog kế tiếp (10 phút).
- Trang chặn của ngrok free ("Visit Site") hiện một lần với mỗi trình duyệt; khi chủ shop cấp quyền thật qua ngrok cần bấm "Visit Site", `accessCode` vẫn giữ trên URL.
- Tên dịch vụ thứ 2 hiển thị theo bảng hãng của website, không theo `accountName` mock.

## Còn lại (cần chủ shop cho phép)
- Bật "Cho phép kết nối Open API" trong CRM thật, xác nhận businessId/depotId, cấp quyền app 78607 (nên chỉ tích quyền đọc sản phẩm/tồn kho trước).
- Bật webhook trên app 78607: callback `https://partly-neutral-troll.ngrok-free.app/integrations/nhanh/webhook`, verify token = `NHANH_WEBHOOK_TOKEN`.
