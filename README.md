# ELIMAZ — website production implementation (staging only)

Đã có giao diện Next.js cho trang chủ/danh mục/tìm kiếm/PDP/giỏ, tài khoản, checkout và chi tiết đơn thử; chưa hoàn thành toàn plan website và **không nhận đơn thật**. Bản thiết kế hiện có tại `docs/storefront/design-v2/prototype/` giữ nguyên.

## Chạy

```sh
npm ci
npm test
npm run typecheck
npm run build
npm start
```

Chạy trong thư mục này. Server bind `127.0.0.1:4175`. Dùng Node bản được Next hỗ trợ; kiểm lần này trên Node 26.12.0 tại máy người dùng, không phải quyết định runtime LTS production. Dependency được pin trong package-lock. `npm run dev` khi phát triển.

## API đã có

| Endpoint | Việc |
|---|---|
| GET `/commerce/v1/categories` | Bốn danh mục fixture |
| GET `/commerce/v1/catalog?q=&categoryId=&size=&cursor=` | Model/variant, ảnh theo màu, giá/tồn thử, phân trang |
| GET `/commerce/v1/products/:slug` | Chi tiết sản phẩm/biến thể/gallery |
| GET `/commerce/v1/inventory/:variantId` | Tồn thử một SKU, không phải nguồn đang cập nhật Nhanh |
| GET `/commerce/v1/addresses?parentId=` | Tỉnh/phường thử; không phải mã địa giới thật |
| POST `/commerce/v1/shipping-options` | Lựa chọn dịch vụ thử gắn với giỏ/địa chỉ/phiên, không lộ tài khoản hãng |
| POST `/commerce/v1/quotes` | Giá server và dịch vụ được chọn, hạn hiệu lực |
| POST `/commerce/v1/checkouts` | Tiếp nhận đúng quote, key chống trùng; trả mã TEST |
| GET `/commerce/v1/checkouts/:intentRef` | Đọc/khôi phục kết quả cùng yêu cầu và phiên |
| GET `/commerce/v1/orders/:publicRef` | Đọc đơn guest đúng phiên hoặc đơn tài khoản đúng khách đã xác minh |

JSON có `{data,meta}` hoặc `{error:{code,requestId}}`; meta rõ nguồn fixture. GET thiết lập cookie HttpOnly cùng origin; POST cần Origin đúng APP_ORIGIN và Content-Type JSON. Frontend gọi cùng origin, cookie gửi tự động; không dùng API token Nhanh từ browser.

```json
{
  "lines": [{"variantId":"test-skirt-navy-xl","quantity":1}],
  "recipient": {
    "name":"Khách thử nghiệm", "mobile":"0900000000",
    "address":"Địa chỉ thử nghiệm", "cityId":101, "wardId":10101,
    "locationVersion":"v2"
  }
}
```

Body trên gọi `POST /shipping-options`; chọn `options[].ref`, rồi gọi `/quotes` với cùng body + `shippingOptionRef` (và `note` tùy chọn). `/checkouts` nhận `{quoteId,quoteVersion,idempotencyKey}`. Không gửi giá/phí/account ID từ browser. Thay hàng/địa chỉ cần chọn dịch vụ và quote mới. Quote không chọn shipping vẫn có thể tính tiền hàng nhưng không được checkout; pending không có nghĩa phí 0. Quote đã chọn trả phí server và payableTotal.

Bộ kiểm thử service/HTTP handler gồm parse input, giá server, sai SKU/tồn/địa chỉ, scope phiên, duplicate và cùng key khác payload, restart, expiration và giả lập lost response→recovery. Đây chưa là bộ ca SW/RX đầy đủ.

## Tương thích Nhanh và giới hạn

`normalizeNhanhProduct` whitelist SKU/giá/ảnh/đúng kho, không trả giá vốn; thiếu kho hoặc VAT mode chưa hỗ trợ phải dừng. `toNhanhOrder` map SKU con, appOrderId, depot/status/địa chỉ theo tài liệu v3, không gửi payment hoặc carrier.autoSend. Hai hàm thuần có test, không thực hiện HTTP request.

**Live transport chưa triển khai/kiểm chứng.** COMMERCE_MODE=nhanh trả CRM_UNAVAILABLE, không fallback fake. Không có secret/token Nhanh hoặc outgoing request trong app này. Bật Open API chưa tự mở live checkout. Chặng B sẽ hoàn thiện transport/import mapping/địa chỉ/VAT/fee/auth/webhook/stock freshness và nghiệm thu có kiểm soát rồi mới bật.

IDs/category/size/stock/prices/locations của fixture không phải mapping đầy đủ công ty; chỉ ảnh và tên mẫu lấy từ source đã dùng ở prototype. Đồ ngủ thiếu ảnh không có SKU mua được. Số lượng tồn fake là snapshot cố định, không là engine giữ tồn; không dùng để chứng minh chống oversell nhiều đơn. Giỏ guest giữ SKU/qty và mã biên nhận dọn giỏ trên thiết bị, không lưu giá/tồn/PII; GET cart-products tra đúng các SKU, chưa có lưu giỏ phía server/đa thiết bị. Hỗ trợ có intake/private files/recovery nhưng chưa hoàn thiện operator handoff hoặc real sync. Backend tài khoản đã triển khai riêng cho staging.

## SQLite hiện tại

Theo yêu cầu người dùng, website dùng SQLite3 trước, qua better-sqlite3 bản pin. File private `.fixture-data/commerce.sqlite`, WAL + transaction cho quote/intent/đơn TEST; tự import JSON fixture cũ một lần, không xóa file gốc. Bảng orders hiện chỉ giả lập đơn nguồn để kiểm API, không bắt nhân bản toàn bộ đơn Nhanh khi live.

Đây vẫn là môi trường fixture localhost; chưa tenant/RLS SaaS, không nhận đơn thật. Commerce đã query/index theo key, owner, intent reference và customer ID; không nạp toàn snapshot. Trước live còn retention/rate/session/backup và kết nối nguồn thật. Không tự mở server PostgreSQL. Không nhập PII thật hoặc chuyển TEST intent sang live. SQLite đặt trên persistent disk cùng host; không dùng file DB chung nhiều máy. Chi tiết tại docs/storefront/17-sqlite-minimal-persistence.md.

Đặc tả: `docs/storefront/api-contract/IMPLEMENTATION.md`, spec 08/12/15. Không có thay đổi dữ liệu CRM.

## Giao diện và kiểm chứng hiện tại

Production build local: http://127.0.0.1:4175. Thiết kế cũ vẫn ở server 4174, không thay thế bằng iframe.

Tailwind v4, Radix Dialog, Motion provider, Lucide, font tự phục vụ và component React đã được cài/dựng. `npm run test:e2e` dùng Playwright + axe; `npm run lint` dùng Biome với ruleset giới hạn, không phải kiểm toàn diện code.

Tiến độ từng task và giới hạn: [progress](docs/release/progress.md), [checkpoint hiện hành](docs/release/checkpoint-08.json). Các kiểm tra không thay toàn bộ SW/RX hoặc 181 trạng thái runtime. Support, các trạng thái còn lại, hardening và live Nhanh chưa hoàn thành; chưa mở bán.

## Tài khoản staging

Better Auth + SQLite `customers.sqlite`: đăng ký email/SĐT liên hệ/mật khẩu/điều khoản, xác minh email, đăng nhập email/mật khẩu, reset, hồ sơ, logout; rate limit lưu DB. Điện thoại hiện chỉ là số liên hệ, chưa là định danh đăng nhập đã xác minh. Google/Facebook chỉ hiện khi có cấu hình thật; chưa nghiệm thu OAuth với đối tác.

Email chỉ vào test sink private khi loopback staging, không có endpoint đọc thư. Token/mật khẩu không ghi log. Live không đủ secret/HTTPS/mail transport thì dừng. Chưa có transport email live từ cấu hình ứng dụng. Secret staging sinh một lần trong file private; không đổi khi restart.

Đơn tạo khi đăng nhập được cấp cho customer ID đã xác minh, không gộp theo số điện thoại/email. Đăng xuất chặn đọc đơn tài khoản cả trên thiết bị đã đặt. Guest vẫn có quyền riêng theo cookie phiên; phục hồi guest sau mất phiên chưa triển khai.

## Chạy dev trên máy với dữ liệu thật (29/10)

```bash
npm run dev:data   # chụp sản phẩm, giá, tồn kho, ảnh, danh mục từ elimaz.com (trang công khai) vào .dev-data/
npm run dev:live   # website dev ở http://127.0.0.1:4175 dùng bản chụp đó
```

Admin dev (thư mục `apps/admin-nhanh`) ở http://127.0.0.1:4176, trỏ vào website dev; đăng nhập bằng tài khoản `ADMIN_ACCOUNTS` trong `.env.local`.
Trong Claude Code: cấu hình `elimaz-dev-web` và `elimaz-dev-admin` trong `.claude/launch.json`.

- Chỉ đọc trang công khai: không cần mã Nhanh, không có đơn hàng hay thông tin khách. Đặt hàng ở đây chỉ tạo đơn thử trên máy, không gửi lên Nhanh.
- Lần chạy `dev:data` đầu tiên tạo sẵn 2 banner và 5 dịp "Hôm nay mặc gì?" như web thật; sửa trong admin dev được giữ lại khi chụp lại dữ liệu.
- Giá giảm lấy đúng như lúc chụp; muốn số liệu mới thì chạy lại `npm run dev:data` (không cần tắt server).
- Địa chỉ giao hàng và phí ship là dữ liệu thử ("Tỉnh/thành thử nghiệm A").
