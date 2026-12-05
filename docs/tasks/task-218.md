# Task 218 (M5-35): Bộ e2e website đầy đủ với CRM — phần website (viết sẵn)

Nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md`
mục «Task 218», ca [WB01]–[WB14], [FS11]. Phiên đêm 27/11 (điều phối M5): chỉ **phần website**, chỉ **viết sẵn** — không
chạy Playwright/e2e nào trên máy này (luật chủ shop 24/11, 26/11). Phần CRM (`crm seed-web-fixture`) do phiên CRM khác
làm trên `apps/crm`; phiên này không sửa gì ở đó.

## Mục tiêu

1. `scripts/export-fixture-for-crm.ts`: xuất dữ liệu fixture mà e2e đang dùng (`src/server/commerce/fixture.ts` + mã
   giảm fixture `ELIMAZTHU10` ở `src/server/promotions/source.ts`) thành một tệp JSON cho CRM seed. Không gọi gì, chỉ ghi
   `--out`.
2. `playwright.crm.config.ts`: ba bộ có sẵn (chromium, promo, webkit) chạy với `COMMERCE_SOURCE=crm` trên bản sao website
   ở cổng 4185; khóa dịch vụ chỉ từ biến môi trường.
3. `tests/e2e/crm-outage.spec.ts`: CRM ngừng giữa lúc mua [WB14]; [FS11] để `test.skip` (đợt 2).
4. Tệp này: đặc tả JSON, bảng WB01–WB14 → test, test e2e phụ thuộc mã cứng và cách sửa, lệnh chạy ở đóng mốc, phần CRM
   còn lại.

## Ảnh hưởng

- Tệp mới: `scripts/export-fixture-for-crm.ts`, `scripts/fixture-uuid.ts` (id dùng chung cho script và spec; không
  `import.meta`, vì Playwright biến spec sang CommonJS), `scripts/export-fixture-for-crm.test.ts`, `playwright.crm.config.ts`,
  `tests/e2e/crm-outage.spec.ts`, `docs/tasks/task-218.md`.
- Không sửa mã chạy của website, không sửa test có sẵn, không đổi giao diện shopper (không cần mockup).
- `crm-outage.spec.ts` nằm trong `tests/e2e` nên bộ chromium thường cũng thấy nó: nó tự `skip` khi
  `E2E_COMMERCE_SOURCE` khác `crm` (chỉ `playwright.crm.config.ts` đặt biến này) → bộ thường thêm 2 test "skipped", không
  đổi số đạt/đỏ.
- Đường cũ (Nhanh/fixture) giữ nguyên: không đụng `COMMERCE_SOURCE` khác `crm`.

## Định dạng tệp fixture cho CRM

Id tính ở `scripts/fixture-uuid.ts` (`fixtureUuid`, `crmVariantId`).

Lệnh tạo (jiti, vì `fixture.ts` import không có đuôi tệp; jiti có sẵn trong `node_modules`):

```
cd apps/storefront-crm
npx jiti scripts/export-fixture-for-crm.ts --out /tmp/elimaz-fixture.json            # bộ thường
npx jiti scripts/export-fixture-for-crm.ts --out /tmp/elimaz-fixture-scale.json --extra-products 150   # playwright.scale
```

Không có `--out` → in ra stdout. `--extra-products N` (0–400) thêm N mẫu đệm `test-extra-1…N` như
`FIXTURE_EXTRA_PRODUCTS`. Hai lần chạy cùng tham số cho **đúng cùng từng byte** (test "stable").

### Quy ước chung

- UTF-8, JSON một đối tượng gốc. `version` là số nguyên; bản này là **1**. Lệnh seed phải từ chối `version` khác 1
  (thoát khác 0, không ghi gì).
- **Id**: mọi `id` là UUID v5 (RFC 4122) của chuỗi `"<kind>:<key>"` dưới không gian tên `namespace`
  (`6f1d3c2a-8b47-4e59-9a0c-2d5e7f81b3c4`, cố định mãi; `kind` ∈ `seller|category|product|variant`, `key` là id fixture
  của website). Lệnh seed **dùng nguyên các id này** làm khóa chính ở CRM (người bán, danh mục, sản phẩm, biến thể) để
  website và spec tính được id CRM từ id fixture (`fixtureUuid` trong script). Website hiện id CRM với tiền tố:
  biến thể `crm-<uuid>`, mẫu `crm-model-<uuid>`, danh mục `crm-cat-<uuid>` (`src/server/crm/mapping.ts`).
- **Idempotent**: chạy seed hai lần trên cùng tệp → không trùng, không lỗi (upsert theo `id`; mã giảm theo `code`).
- **Tiền**: số nguyên đồng (int64), > 0. **Thứ tự**: mảng giữ đúng thứ tự fixture; seed giữ `position`.
- Không có dữ liệu cá nhân, không SĐT, không email, không URL ngoài, không mã Nhanh (test "no personal data").

### Các trường

| Đường dẫn | Kiểu | Ý nghĩa / việc seed làm |
|---|---|---|
| `version` | `1` | Phiên bản định dạng |
| `namespace` | uuid | Không gian tên UUID v5 ở trên (để kiểm, không cần lưu) |
| `seller.{id,key,name}` | uuid, `"elimaz-e2e"`, chuỗi | Người bán (Page/shop) thử nghiệm; mọi sản phẩm có `sellerId` = `seller.id`. Seed tạo nếu chưa có |
| `categories[]` | mảng | Danh mục cấp gốc |
| `categories[].id/key/name/slug` | uuid / chuỗi | `slug` = slug tiếng Việt của tên (`slugify` của website); tên ra slug rỗng → `key` |
| `categories[].parentId` | `null` | Bản 1 chỉ có cấp gốc |
| `categories[].position` | int ≥ 0 | Thứ tự hiện |
| `categories[].hasProducts` | bool | `false` = danh mục có ở CRM nhưng chưa có hàng (fixture `upcomingCategories`): seed vẫn tạo |
| `products[]` | mảng | Mẫu |
| `products[].id/key/sellerId` | uuid / chuỗi / uuid | |
| `products[].code` | chuỗi, duy nhất | Mã mẫu ở CRM (mẫu đệm không có mã ở fixture → `key` viết hoa, vd `TEST-EXTRA-1`) |
| `products[].name` | chuỗi | |
| `products[].status` | `"active"` | Đang bán |
| `products[].position` | int ≥ 0 | Thứ tự fixture; seed đặt `createdAt = mốc + position giây` (sắp xếp "Mới nhất" ổn định) |
| `products[].categoryIds` | uuid[] (1 phần tử) | Phải có trong `categories` |
| `products[].fixtureSlug` | chuỗi | Đường dẫn ở chế độ fixture (`/san-pham/<fixtureSlug>`); seed **không** lưu, chỉ để sửa test |
| `products[].storefrontSlug` | chuỗi | Đường dẫn website sẽ dựng ở chế độ CRM (`slugify(name)-slugify(code)`, cùng luật `mapCrmCatalog`, test kiểm; nếu hai mẫu ra cùng slug, website thêm `-<8 ký tự đầu của id>` cho mẫu sau — fixture hiện không có trường hợp này); seed **không** lưu |
| `products[].attributes[]` | `{name,value,position}` | Thuộc tính mẫu như `WebAttr` (vd `Xuất xứ`, `Chất liệu`); nhiều giá trị cùng tên = nhiều dòng; `position` từ 1 |
| `products[].measureCm?` | `{length?,width?,height?}` | Kích thước (cm) nhân viên nhập; seed lưu vào trường kích thước của mẫu nếu CRM có, không có thì bỏ qua (xem "Việc phát hiện thêm") |
| `products[].images[]` | mảng | Ảnh theo thứ tự hiện |
| `products[].images[].position` | int ≥ 0 | Thứ tự trong mẫu |
| `products[].images[].color` | chuỗi | Màu của biến thể mà ảnh thuộc về (`WebImage.color`) |
| `products[].images[].file` | chuỗi | Đường dẫn tương đối từ `apps/storefront-crm` (vd `public/media/fixture/product-4.jpg`); seed nhận `--images-root <thư mục website>`, tải lên qua module tệp của CRM, chờ `ready` |
| `products[].images[].sha256` | hex | Seed kiểm trước khi tải; lệch → thoát khác 0 |
| `products[].variants[]` | mảng (có thể rỗng) | Mẫu không có biến thể (`test-nightwear`) vẫn tạo: website ẩn nó như ở fixture |
| `products[].variants[].id/key` | uuid / chuỗi | |
| `products[].variants[].sku` | chuỗi, duy nhất | = `key` |
| `products[].variants[].barcode` | `""` | Không có mã vạch |
| `products[].variants[].color/size` | chuỗi | Trục màu, cỡ |
| `products[].variants[].price` | int VND > 0 | Giá bán |
| `products[].variants[].stock` | int ≥ 0 | Số tồn ở kho mặc định (đặt tuyệt đối bằng phiếu điều chỉnh, không cộng dồn khi chạy lại); 0 = hết hàng nhưng vẫn đang bán |
| `coupons[]` | mảng | Mã giảm của kênh web |
| `coupons[].code` | chuỗi HOA | |
| `coupons[].kind` | `"percent"\|"amount"` | |
| `coupons[].value` | int | % (1–100) hoặc số đồng |
| `coupons[].maxDiscount` | int \| null | Trần giảm (đồng) |
| `coupons[].minSubtotal` | int \| null | Đơn tối thiểu (đồng) |
| `coupons[].startsAt/endsAt` | ISO 8601 UTC | Hiệu lực (`ELIMAZTHU10`: 2026-01-01 → 2027-01-01) |
| `coupons[].usageLimit` | int \| null | Tổng lượt; `null` = không giới hạn. Chạy lại seed đặt lại lượt đã dùng về 0 |
| `coupons[].combinableWithSale` | bool | `false` = không dùng chung với giá giảm/chiến dịch |
| `coupons[].channel` | `"web"` | |
| `coupons[].productIds` | uuid[] | Rỗng = mọi sản phẩm |
| `locations[]` | `{code,name,wards[{code,name}]}` | Đơn vị hành chính thử (`101` "Tỉnh/thành thử nghiệm A", ward `10101`…): e2e chọn chúng ở trang đặt hàng. Seed chỉ thêm khi chưa có mã đó, và chỉ khi `CRM_ENV != production` |

Không xuất (cố ý): chương trình flash sale fixture `TEST-FLASH-*` (flash sale là đợt 2, chờ chủ shop), mã sinh nhật
(website/CRM tạo lúc chạy), chiến dịch, banner, bộ phối (e2e tạo qua admin, ở CRM mode do CRM quản — xem bảng mã cứng),
hãng giao hàng (cấu hình của CRM, xem "Phần CRM còn lại").

Ví dụ (rút gọn: 1 ảnh, 1 biến thể):

```json
{
 "version": 1,
 "namespace": "6f1d3c2a-8b47-4e59-9a0c-2d5e7f81b3c4",
 "seller": { "id": "1248f35f-9fee-5414-b090-d68c1376ac20", "key": "elimaz-e2e", "name": "ELIMAZ (dữ liệu thử nghiệm)" },
 "categories": [{ "id": "b09cd008-a0e2-5237-bbae-206dcd563d6d", "key": "test-skirts", "name": "Chân váy nữ",
   "slug": "chan-vay-nu", "parentId": null, "position": 2, "hasProducts": true }],
 "products": [{
  "id": "37ff56de-6c71-5211-b190-cdb2ff3a6d60", "key": "test-skirt", "sellerId": "1248f35f-9fee-5414-b090-d68c1376ac20",
  "code": "ECV26.002", "name": "Chân váy chữ A xòe", "status": "active", "position": 0,
  "categoryIds": ["b09cd008-a0e2-5237-bbae-206dcd563d6d"],
  "fixtureSlug": "chan-vay-chu-a-xoe", "storefrontSlug": "chan-vay-chu-a-xoe-ecv26-002",
  "attributes": [{ "name": "Xuất xứ", "value": "Việt Nam", "position": 1 }],
  "images": [{ "position": 0, "color": "Xanh than", "file": "public/media/fixture/product-4.jpg",
    "sha256": "f409fa5fbc423ac0886e85a2f095be0134803f08382095b067bd0cd43ebac4c2" }],
  "variants": [{ "id": "57e43b88-f6ff-5069-9412-e6470dc8aa56", "key": "test-skirt-navy-xl", "sku": "test-skirt-navy-xl",
    "barcode": "", "color": "Xanh than", "size": "XL", "price": 499000, "stock": 3 }]
 }],
 "coupons": [{ "code": "ELIMAZTHU10", "kind": "percent", "value": 10, "maxDiscount": 50000, "minSubtotal": 300000,
   "startsAt": "2026-01-01T00:00:00.000Z", "endsAt": "2027-01-01T00:00:00.000Z", "usageLimit": 100,
   "combinableWithSale": false, "channel": "web", "productIds": [] }],
 "locations": [{ "code": "101", "name": "Tỉnh/thành thử nghiệm A", "wards": [{ "code": "10101", "name": "Phường thử nghiệm A" }] }]
}
```

Bản đủ hiện nay: 6 danh mục, 9 mẫu, 39 biến thể, 1 mã giảm, 2 tỉnh (mỗi tỉnh 1 phường).

## Phần CRM còn lại (phiên CRM, repo `apps/crm`)

`crm seed-web-fixture --file <json> --images-root <apps/storefront-crm> [--tenant <id>]` (`cmd/crm/seed_web_fixture.go`):

1. Từ chối khi `CRM_ENV = production` (thoát khác 0, không mở kết nối ghi). Từ chối `version` ≠ 1, id không phải UUID v5
   dưới `namespace`, tham chiếu không giải được (`sellerId`, `categoryIds`), `sku`/`code` trùng, giá ≤ 0, tồn < 0,
   `sha256` lệch. Kiểm hết trước khi ghi; ghi trong một transaction (ảnh tải trước, gắn sau).
2. Upsert theo `id`: người bán, danh mục (`slug`, `position`), mẫu (`code`, `name`, `status`, `categoryIds`,
   `attributes`, `createdAt = mốc cố định + position giây`), biến thể (`sku`, `barcode`, màu, cỡ, giá, đang bán), ảnh
   (tải `images[].file` qua module tệp, gắn theo `position` và `color`).
3. Tồn: đặt **tuyệt đối** ở kho mặc định bằng chứng từ điều chỉnh (chạy lại không cộng dồn); nhả mọi giữ hàng cũ của
   các biến thể này (để mỗi lượt e2e bắt đầu sạch).
4. Mã giảm: upsert theo `code`, kênh web, đặt lại lượt đã dùng về 0.
5. Đơn vị hành chính thử: thêm khi chưa có mã.
6. Phát sự kiện đổi danh mục/giá/tồn như khi nhân viên sửa (để bộ đệm web và bản sao của website thấy ngay).
7. Hãng giao hàng: bật ít nhất một hãng giả cho kênh web (adapter giả của M3) để trang đặt hàng có lựa chọn; tên hãng
   ghi vào đây khi làm, vì test có sẵn chọn "Hãng giao hàng A" (xem bảng mã cứng).
8. In số đếm từng loại; test Go trên PostgreSQL thật: seed hai lần = một bản; `CRM_ENV=production` → từ chối; tệp
   hỏng từng kiểu → từ chối, không ghi gì. Đọc định dạng ở mục trên; test website `scripts/export-fixture-for-crm.test.ts`
   là nguồn sự thật cho các ràng buộc.

Sau đó (đóng mốc): `crm service-key create` cho website (quyền web), dùng khóa ở `CRM_SERVICE_KEY` của lệnh chạy dưới.

## Bảng WB01–WB14 → test phủ

Lưu ý: nhiều spec có sẵn (unhappy, price-review, shipping-changed, cart-lock) giả lập câu trả lời API bằng `page.route`,
nên ở nguồn CRM chúng kiểm phần hiển thị của website, không kiểm CRM; phần CRM của ca là cột vitest và test Go.
Cột "vitest (CRM giả)" chạy được hôm nay (`tests/support/fake-crm.ts`); cột "e2e" là spec website chạy ở đóng mốc với
`playwright.crm.config.ts` (chưa chạy). Phần Go của CRM có test riêng ở `apps/crm` (Task 192–198 của kế hoạch).

| Ca | Nội dung | vitest (CRM giả) | e2e (nguồn CRM, viết sẵn / có sẵn) |
|---|---|---|---|
| WB01 | Đặt hàng → đơn vào CRM đúng món, giá, địa chỉ | `src/server/crm/orders.test.ts` «quote: the CRM's numbers», «a direct order: same key as the externalRef…»; `shipping.test.ts` «shipping through the CRM»; `feedback-intake.test.ts` «web-order pause» | `checkout.spec.ts` «guest selects location and carrier, submits once…», «someone else receives the parcel…» |
| WB02 | Sản phẩm, tồn đổi ở CRM → website đổi | `catalog-sync.test.ts` «a price changed in the CRM shows after one sync round»; `commerce-crm.test.ts` «lists the CRM products…»; `mapping.test.ts` | `product-cart.spec.ts`, `discovery.spec.ts`, `product-design.spec.ts` (hiển thị từ CRM); đổi giá trực tiếp ở CRM: chưa có e2e (cần seed đổi giá giữa chừng — ghi ở "Việc phát hiện thêm") |
| WB03 | Tra đơn của mình, không xem đơn người khác | `orders.test.ts` «order page: the CRM's view…», «the feed moves the order page status…» | `support.spec.ts` «order lookup needs the order code plus the phone it was placed with…» |
| WB04 | Yêu cầu hủy/đổi từ trang đơn → vào CRM | `support.test.ts` «create», «the request page: staff words from the CRM»; `orders.test.ts` «cancel: at once, or a request for staff…» | `support.spec.ts` «customer sends cancel request with a private image; receipt is not cancellation»; `support-reply.spec.ts` (dùng admin → xem bảng mã cứng) |
| WB05 | Quà sinh nhật: kiểm mã, ghi lượt ở CRM | `promotions.test.ts` «a birthday code tied to a phone»; `birthdays.test.ts` | `tests/e2e-promo/birthday.spec.ts` (dùng admin → xem bảng mã cứng) |
| WB06 | Giảm theo chiến dịch ghi trên đơn | `campaigns.test.ts` «30 % on two products: card, cart quote and the CRM's quote show the same price»; `orders.test.ts` «a CRM campaign: sale price per unit…», «web campaign rounding…» | `tests/e2e-promo/campaign-link.spec.ts` (tạo chiến dịch qua admin → xem bảng mã cứng) |
| WB07 | Bấm hai lần / mất kết nối → một đơn | `orders.test.ts` «double click…», «CRM wrote it but the answer was lost…», «two queue rounds overlapping…» | `price-review.spec.ts` «an inaccessible pending request keeps the same key…», `cart-lock.spec.ts` «two result tabs apply one purchase once…», `checkout.spec.ts` «…submits once…» |
| WB08 | Tranh món cuối | `orders.test.ts` «out of stock on the queue's resend…», «classifies every CRM answer…» (409 out_of_stock) | `unhappy.spec.ts` «an order the stock system refused starts again with a new request key» (câu trả lời giả lập bằng `page.route`) |
| WB09 | Món ngừng bán → từ chối, không đổi món | `mapping.test.ts` (3 ca [WB09]); `catalog-sync.test.ts` «a discontinued variant cannot be ordered»; `commerce-crm.test.ts` | — (chưa có e2e; seed có thể thêm một biến thể ngừng bán cho ca này — ghi ở "Việc phát hiện thêm") |
| WB10 | Giá đổi → báo, xác nhận lại | `orders.test.ts` «price changed between quote and order → no order, 'confirm again'» | `price-review.spec.ts` «updated quote price requires explicit review…», «a definitive re-quote rejection…»; `shipping-changed.spec.ts` |
| WB11 | Mã còn 1 lượt, hai khách → một người | `promotions.test.ts` «[WB11] the code used by another order meanwhile…» | `tests/e2e-promo/promotions.spec.ts`, `coupon-phone.spec.ts` (một khách; tranh hai khách là test Go của CRM) |
| WB12 | Hủy đúng lúc gửi hãng → một bên | `orders.test.ts` «cancel: at once, or a request for staff; refusals in the website's words» (tranh thật: test Go `CancelFromWeb` × `CreateShipment` của CRM) | — (không dựng được tranh từ trình duyệt; phần website là hiện đúng câu trả lời) |
| WB13 | Sửa giá trong yêu cầu → CRM không tin | `orders.test.ts` «sends the copy's price only to compare…», «an amount from the browser is refused, never used» | `price-review.spec.ts` «updated quote price requires explicit review…» (website chỉ hiện giá CRM trả) |
| WB14 | CRM ngừng: vẫn xem hàng, đơn chờ, tự gửi lại, không trùng | `orders.test.ts` «CRM down for three rounds, then back → exactly one order…», «CRM down at quote time…»; `catalog-sync.test.ts` «CRM down»; `commerce-crm.test.ts` «the CRM down: the catalogue still comes from the copy»; `feedback-intake.test.ts` «an order already queued…» | **`tests/e2e/crm-outage.spec.ts`** «CRM stops mid-purchase…» (mới, viết sẵn): lúc CRM ngừng vẫn xem được sản phẩm, đặt được đơn, trang kết quả như hôm nay khi nguồn chưa trả lời («Đang tiếp nhận đơn» / «Kết quả vẫn đang được xác minh», chưa có «Cảm ơn»); CRM bật lại → trong 2 phút `GET /orders/{externalRef}` = 200, `webOrderChanges` có đúng 1 id cho externalRef (kiểm lại sau 35 s), tải lại trang kết quả thấy «Cảm ơn bạn đã chọn ELIMAZ» |
| FS11 | Flash sale tạm ngưng khi CRM ngừng | — (đợt 2) | `crm-outage.spec.ts` có `test.skip` ghi lý do: flash sale là đợt 2, chờ chủ shop (QĐ2), `FLASH_SALE_ENABLED=0` ở bộ CRM |

## Test e2e phụ thuộc mã cứng của nguồn fixture/Nhanh, và cách sửa (CHƯA sửa)

Kế hoạch: "không sửa test có sẵn; nếu một test e2e phụ thuộc mã Nhanh cứng, ghi tên và cách sửa vào tệp task trước khi
sửa". Ở chế độ CRM, id và đường dẫn khác fixture, nên các nhóm dưới sẽ đỏ cho tới khi sửa. Cách sửa chung đề xuất: một
helper `tests/e2e/fixture-ids.ts` đọc `E2E_COMMERCE_SOURCE`: `variant("test-skirt-navy-xl")` → nguyên id ở fixture,
`crm-` + `fixtureUuid("variant", …)` ở CRM; `productPath("test-skirt")` → `/san-pham/<fixtureSlug>` hoặc
`/san-pham/<storefrontSlug>` (lấy từ cùng hàm của `scripts/export-fixture-for-crm.ts`). Sửa từng spec chỉ là thay chuỗi
bằng lời gọi helper, không đổi ý test.

| Nhóm | Spec | Vì sao đỏ ở CRM | Cách sửa |
|---|---|---|---|
| Id biến thể fixture trong giỏ (`localStorage elimaz-cart-v1`, `variantId: "test-…"`) | account, audit-0611, cart-addons, cart-design, cart-lock, cart-select, checkout, checkout-note, delivery-estimate, design-sync, engagement, keyboard, layout-matrix, order-bar, price-review, product-cart, release-0511, responsive, shein-learnings, shipping-changed, smoothness, support, support-reply, tracking, unhappy; promo: birthday, carrier-settings, coupon-phone, promotions, result-layout | Ở CRM id là `crm-<uuid>` | `variant("…")` của helper |
| Đường dẫn sản phẩm `/san-pham/<slug fixture>` | admin, audit-0611, buy-button, buy-row-sweep, buybox-need-size, cart-lock, csp-report-only, delivery-estimate, design-sync, engagement, home-design, live-behaviour, order-bar, product-bar-first-screen, product-cart, product-design, product-measure, product-origin, product-styles, responsive, shein-learnings, size-chart, unhappy; promo: promotions | Ở CRM slug = tên + mã (`chan-vay-chu-a-xoe-ecv26-002`) | `productPath("…")`; hoặc vào từ danh sách bằng tên sản phẩm |
| Tên hãng "Hãng giao hàng A" | cart-select, checkout, design-sync, price-review, release-0511, unhappy; promo: birthday, carrier-settings, promotions, result-layout | Hãng do CRM cấu hình (QĐ19) | Seed bật một hãng giả; test chọn theo tên lấy từ biến `E2E_CARRIER_NAME` (mặc định "Hãng giao hàng A") hoặc chọn radio đang tích |
| Số tiền phụ thuộc phí ship fixture (vd "529.000" ở checkout) | checkout, cart-select, price-review, promotions, result-layout | Phí do hãng giả của CRM tính | Hãng giả của seed trả đúng phí fixture (30.000 nội thành thử) hoặc test đọc phí từ trang |
| Chức năng admin đã dời về CRM (ghi qua admin → 410 `moved_to_crm` ở CRM mode, Task 450) | admin, home-banners, home-looks, look-page, release-0511 (phần admin), support-reply, top-bar-run; promo: campaign-link, birthday, carrier-settings, result-layout | Dữ liệu (banner, bộ phối, chiến dịch, trả lời yêu cầu, quà sinh nhật, hãng) giờ tạo ở CRM | Phần hiển thị: tạo dữ liệu qua API admin của CRM (hoặc seed mở rộng `version 2`) rồi giữ phần kiểm trên website; phần thao tác admin website: `test.skip(E2E_COMMERCE_SOURCE==="crm", "đã dời về CRM, kiểm ở CRM")` có ghi tên trong tệp task |
| `admin.spec.ts` «Kết nối Nhanh», «Dữ liệu thử; chưa nối Nhanh.» | admin | Màn nối Nhanh không áp dụng ở CRM | `skip` ở CRM mode kèm lý do |
| Kích thước (cm) `measureCm` | product-measure (và chỗ hiện kích thước ở buy-button, layout-matrix, order-bar, shein-learnings, size-chart nếu kiểm số cm) | ~~`src/server/crm/mapping.ts` chưa đọc kích thước từ CRM~~ **Đã xong (Task 516w, 27/11):** CRM Task 516 gửi `measureCm`, mapping đọc nó | Không `skip` nữa: ca kích thước chạy ở CRM mode như nguồn Nhanh (chỉ còn đổi đường dẫn theo dòng "Đường dẫn sản phẩm" ở trên) |
| Danh mục `nhanh-cat-da-xoa` | seo «…categoryId=nhanh-cat-da-xoa…» | Ở CRM danh mục là `crm-cat-<uuid>`; ca "danh mục đã xóa" vẫn đúng ý nhưng id nên theo nguồn | Dùng `crm-cat-00000000-…` ở CRM mode |
| Ảnh chụp chuẩn | visual-baseline (đã đỏ sẵn 8 ca trên main), product-design | Ảnh/thứ tự có thể khác chút | So với 9 đỏ sẵn; làm mới baseline chỉ khi chủ shop OK |
| Mẫu giá 0 ₫ "Chưa mở bán" | price-review «a cart line without a price yet (0 ₫ in Nhanh)…» | CRM không cho giá 0 (seed từ chối) | Ca này chỉ cho nguồn Nhanh: `skip` ở CRM mode kèm lý do |
| Mã giảm `ELIMAZTHU10`, flash `TEST-FLASH-*` | promo: promotions, coupon-phone | Mã do seed tạo (giữ nguyên tên); flash là đợt 2 | Mã: chạy được sau seed. Ca flash: `skip` ở CRM mode tới đợt 2 |

## Sửa mã cứng (05/12/2026, sau lượt chạy CI 47365284140: chromium 97 qua / 249 hỏng, promo 5 / 33)

- `tests/e2e/fixture-ids.ts`: `variantId`, `variantIds` (đưa vào hàm trình duyệt làm đối số), `productId`, `categoryId`,
  `productPath`/`productSlug` (đọc `storefrontSlug` từ tệp `E2E_CRM_FIXTURE_FILE` — workflow đưa tệp đã seed;
  `playwright.crm.config.ts` tự xuất khi chưa đặt). Mọi spec ở bảng trên đã chuyển sang helper; thêm nhóm
  `categoryId=test-skirts` (buy-button, release-0511, product-styles, discovery-design, unhappy, shein-learnings,
  home-banners, layout-matrix) → `crm-cat-<uuid>`.
- Ảnh: `scripts/crm-e2e-photos.mjs` gắn ảnh fixture vào CRM qua API console (tải lên → imager → gắn theo màu), thẻ nhân
  viên từ `tools/devaccess` của CRM; workflow bật profile `imager`, `CRM_REQUIRE_IMAGES=1`. Ảnh có URL https giả
  (`CRM_FILES_ORIGIN=https://127.0.0.1:8336`): next/image không tải ảnh từ địa chỉ máy cục bộ, nên trang hiện ảnh thay thế.
- `tests/e2e/crm-staff.ts`: test dựng dữ liệu CRM quản (cài đặt quà sinh nhật) bằng API console với thẻ devaccess
  (result-layout, birthday «card fits»).
- Bỏ qua chỉ khi `E2E_COMMERCE_SOURCE=crm`, lý do ghi trong test:
  - flash `TEST-FLASH-*` (đợt 2): promotions.spec 7 test (24 ca theo bề rộng).
  - dữ liệu do CRM quản, chưa dựng qua API CRM (`movedToCrm`): admin «staff pause checkout…», home-banners «follows the
    admin list…» và «an uploaded designer banner…», home-looks, look-page, top-bar-run «looks buttons…», support-reply,
    release-0511 «feedback…», promo: birthday «birthday saved after an order…», carrier-settings (CRM seed chỉ có một
    hãng giả), campaign-link (cả tệp). Việc còn lại: dựng qua API console bằng `crm-staff.ts`.
  - mẫu không biến thể `test-nightwear` (`NO_VARIANT_MODEL`): website ở nguồn CRM không hiện mẫu không có gì để bán (và
    không ảnh) — `mapCrmCatalog`, đúng ý; product-measure (ca đồ ngủ), product-styles (đoạn đồ ngủ), discovery-design
    đếm 3 danh mục thay 4.

### Thêm sau các lượt chạy 05/12

- Tồn thật: ở CRM đơn trừ tồn thật (fixture không bao giờ hết), "Chân váy chữ A xòe" Xanh than XL chỉ có 3 → sau vài
  spec giỏ không còn món để đặt. Spec có mua gọi `restoreFixtureStockOnCrm()` (`tests/e2e/crm-staff.ts`): trước mỗi test
  ở nguồn CRM chạy lại `crm seed-web-fixture` (`CRM_RESEED_CMD`, workflow viết `reseed.sh`; seed đặt tồn tuyệt đối,
  lượt mã về 0).
- Ảnh tải thật trong CI: proxy HTTPS trên runner (127.0.0.1:8336 → SeaweedFS, chứng chỉ tạo tại chỗ,
  `NODE_EXTRA_CA_CERTS`) và `next.config.ts` `images.dangerouslyAllowLocalIP` chỉ khi `E2E_IMAGES_ALLOW_LOCAL_IP=1` và
  không phải bản build production.
- `tests/e2e/crm-warmup.ts` (globalSetup chỉ của `playwright.crm.config.ts`): gọi một lần các trang và route API chính
  trước test đầu (next dev biên dịch lần đầu 10 s+).
- Quà sinh nhật đặt qua CRM: website đọc cài đặt của CRM tối đa mỗi phút (`BIRTHDAY_SETTINGS_TTL_MS`) → `setCrmBirthdayGift`
  chỉ đổi khi khác và chờ hết phút đó.
- Bỏ qua thêm, chỉ ở CRM, lý do trong test: cart-design «short stock…», engagement «PDP hints low stock…», release-0511
  «checkout shows "Chỉ còn N"…» (`NO_EXACT_STOCK`: danh mục CRM không có số tồn, website không hiện "Chỉ còn N"); price-review
  «updated quote price…» (`ONE_CARRIER`: seed chỉ bật một hãng); support «cancel request…» (CRM hủy ngay đơn chưa giao hãng).
- Kỳ vọng theo nguồn: product-styles — thứ tự thuộc tính và giá trị là thứ tự chung của shop ở CRM; shipping-changed — cú
  bấm cuối `force` (một hãng: nút đã khóa, đằng nào cũng không gửi).
- Đỏ không do CRM: result-layout (promo) 2 test và visual-baseline 8 ca so ảnh chụp chuẩn; ảnh chuẩn chỉ có bản
  `*-darwin.png`, chạy trên Linux thì "snapshot doesn't exist". Thêm bản Linux cần OK của chủ shop.

### Kết quả lượt 47435837423 (04/12, CRM 48e8c9b = gop-0412 5c0b1b20, Task 668)

| Bộ | Qua | Hỏng | Bỏ qua | Ghi chú hỏng |
|---|---|---|---|---|
| chromium | 319 | 9 | 52 | 8 visual-baseline (ảnh chuẩn chỉ có bản darwin), touch-prefetch (cũng đỏ ở nguồn fixture với `next dev`) |
| promo | 9 | 2 | 39 | result-layout 2 test: ảnh chuẩn chỉ có bản darwin |
| webkit | 588 | 64 | 106 | 16 visual-baseline; ~48 còn lại phần lớn là điều hướng phía trình duyệt không xong trong 5 s, hết giờ 30 s (WebKit trên runner Linux 4 lõi, `next dev`); chưa có lượt webkit nguồn fixture trên cùng runner để đối chiếu |

WB14 `crm-outage` qua ở chromium; ở webkit đỏ (trang sản phẩm không hiện trong 5 s lúc CRM ngừng).

### Vòng 05/12 (theo điều phối): bản build production, dữ liệu CRM dựng qua API console, mốc fixture

- Cả hai workflow (crm-integration-e2e, fixture-e2e-baseline mới) chạy `next build` + `next start`
  (`PLAYWRIGHT_PRODUCTION=1`): `next dev` không bao giờ prefetch link (touch-prefetch đỏ cả ở fixture vì vậy) và dịch
  lạnh từng trang. Ảnh của CRM vẫn tải được nhờ `images.dangerouslyAllowLocalIP` chỉ khi `APP_ORIGIN` là 127.0.0.1/localhost.
- Bỏ hết skip `movedToCrm`: admin (tạm dừng nhận đơn qua `PUT /web-intake`), support-reply (`order-requests/{id}/status`),
  release-0511 feedback (`GET/PATCH /feedback`), home-looks, look-page, top-bar-run (`PUT /content/looks`), home-banners
  (`PUT /content/banners`, ảnh `web_banner`), campaign-link (`/web-campaigns`), birthday «saved…» (cài đặt, lượt phát,
  danh sách qua console; đơn giao xong qua hãng giả: xác nhận, gửi hãng, `fakecarrier /admin/parcels/{tracking}/advance`,
  `shipments/{id}/sync`). support «cancel request…» theo hợp đồng webCancelOrder (QĐ18): ở CRM đơn chưa gửi hãng bị hủy ngay.
- "Chỉ còn N" ở nguồn CRM: website đọc `lowStockQuantity` (CRM Task 676, 1–3) ở danh mục và `/web/availability`;
  3 test không còn skip.
- Còn skip: flash (đợt 2); price-review «updated quote price…» và
  carrier-settings (`ONE_CARRIER`, chờ CRM Task 669 bật hãng B).

## E2E viết sẵn, chưa chạy

- `tests/e2e/crm-outage.spec.ts` › «CRM stops mid-purchase: products still show, the order is taken, then sent once when
  the CRM is back [WB14]» — viết sẵn, chưa chạy.
- `tests/e2e/crm-outage.spec.ts` › «CRM stops during a flash sale… [FS11]» — `test.skip` (đợt 2).
- `playwright.crm.config.ts` — chưa chạy; đã kiểm bằng cách nạp tệp qua jiti (không chạy Playwright): ba bộ cho đúng
  testDir/project, cổng 4185, `COMMERCE_SOURCE=crm`, khóa lấy từ môi trường, từ chối khi thiếu khóa hoặc tên bộ sai.

Lệnh chạy ở đóng mốc (trên bể, không trên Mac của chủ shop), trên **bản sao** của `apps/storefront-crm`:

```
# 0. CRM: docker compose -f apps/crm/docker/compose.dev.yml up -d ; crm ba vai trò (api 4197, 4191) ; migrate
#    (không dùng 4190: cổng "bad port" của chuẩn Fetch, fetch của Node từ chối trước khi nối)
cd <bản sao storefront-crm>
npx jiti scripts/export-fixture-for-crm.ts --out /tmp/elimaz-fixture.json
crm seed-web-fixture --file /tmp/elimaz-fixture.json --images-root <bản sao storefront-crm>   # phiên CRM làm lệnh này
export CRM_SERVICE_KEY=$(crm service-key create --name website-e2e …)   # không in, không ghi vào tệp
export CRM_API_URL=http://127.0.0.1:4197
export CRM_API_STOP_CMD="docker compose -f <apps/crm>/docker/compose.dev.yml stop api"     # hoặc lệnh dừng tiến trình api
export CRM_API_START_CMD="docker compose -f <apps/crm>/docker/compose.dev.yml start api"
# Seed lại trước mỗi bộ (tồn, lượt mã về đầu):
CRM_E2E_SUITE=chromium npx playwright test -c playwright.crm.config.ts
CRM_E2E_SUITE=promo    npx playwright test -c playwright.crm.config.ts
CRM_E2E_SUITE=webkit   npx playwright test -c playwright.crm.config.ts
# Chỉ spec mới:
CRM_E2E_SUITE=chromium npx playwright test -c playwright.crm.config.ts tests/e2e/crm-outage.spec.ts
# Đối chiếu: cùng ba bộ ở nguồn hiện tại trên main
npx playwright test ; npx playwright test -c playwright.promo.config.ts ; npx playwright test -c playwright.webkit.config.ts
```

So sánh: 9 test đã đỏ sẵn trên main (bộ chromium: `visual-baseline.spec.ts` 8 ca — trang chủ, danh sách, trang sản phẩm,
bảng tìm kiếm ở 390×844 và 1512×767 — và `product-design.spec.ts` «mobile product dock returns missing-size focus…»)
ghi riêng, không tính là đỏ mới. Mọi đỏ mới khác: trước hết đối chiếu bảng "mã cứng" ở trên (sửa bằng helper, ghi tên
vào đây trước khi sửa), sau đó mới coi là lỗi website/CRM. Next dev có lúc tự dừng vì thông báo bản vá bảo mật: chạy lại.
Ghi bảng kết quả (số test, đạt, đỏ, đỏ sẵn, skipped) vào `apps/crm/docs/tasks/task-218.md` như Step 3 của kế hoạch.

## Test (chạy được hôm nay)

`scripts/export-fixture-for-crm.test.ts` (26 ca, vitest): UUID v5 khớp vector RFC 4122; id ổn định, không trùng giữa các
loại; mọi id trong tệp duy nhất; đủ danh mục (cả 2 danh mục chưa có hàng) đúng thứ tự; mẫu, biến thể, giá, tồn đúng y
fixture và đúng thứ tự; tồn 0 vẫn giữ; mẫu không biến thể giữ nguyên; ảnh đúng tệp + sha256, đúng thứ tự theo màu;
`Xuất xứ`/thông số thành `attributes` và `mapCrmCatalog` đọc lại ra đúng `origin`/`specs` và đúng `storefrontSlug`;
mã `ELIMAZTHU10` đúng từng trường; đơn vị hành chính; hai lần build cùng byte; không SĐT/email/URL/“nhanh”; từ chối 8 kiểu
đầu vào hỏng (giá lẻ, giá 0, tồn âm, danh mục lạ, biến thể trùng, ảnh ngoài thư mục fixture, thiếu tệp ảnh, mã không
hoạt động); mẫu đệm không mã nhận mã = key; dòng lệnh `--extra-products 3` và từ chối tham số lạ; `crmVariantId` =
`CRM_VARIANT_PREFIX` + UUID; spec chỉ import `fixture-uuid.ts`, tệp này không có `import.meta` (canh lỗi nạp spec).

## Bằng chứng

```
$ npx vitest run scripts/export-fixture-for-crm.test.ts
 Test Files  1 passed (1)
      Tests  26 passed (26)

$ npx esbuild tests/e2e/crm-outage.spec.ts --bundle --format=cjs … → 0 lần "import.meta" (spec nạp được dưới Playwright)

$ npx jiti scripts/export-fixture-for-crm.ts --out <scratchpad>/fx.json
export-fixture-for-crm: 6 categories, 9 products, 39 variants, 1 coupons → …/fx.json

$ npm run typecheck        → tsc --noEmit (không lỗi; tsconfig gồm scripts/, tests/, playwright.crm.config.ts)
$ npm run lint             → biome lint src tests: Checked 441 files … No fixes applied.
$ npm test                 → crm-contract --check: ok ; Test Files 98 passed (98) ; Tests 874 passed (874)
  (6 lần chạy cả bộ: 5 lần xanh hết; 1 lần có 1 test đỏ không xác định được tên và không lặp lại ở 5 lần chạy sau —
  nhiều khả năng là test giới hạn báo giá dễ đỏ theo thứ tự chạy đã biết, không thuộc tệp của task này)

# Nạp playwright.crm.config.ts qua jiti (không chạy Playwright), khóa giả đúng dạng:
CRM_E2E_SUITE=chromium → testDir ./tests/e2e, projects [chromium], baseURL http://127.0.0.1:4185, COMMERCE_SOURCE crm
CRM_E2E_SUITE=promo    → testDir ./tests/e2e-promo, projects [chromium], PROMO_* như bộ promo, không còn COMMERCE_MODE
CRM_E2E_SUITE=webkit   → testDir ./tests/e2e, projects [webkit-iphone, webkit-desktop]
thiếu khóa → "CRM_SERVICE_KEY is missing or not an ek_… key" ; CRM_E2E_SUITE=x → "CRM_E2E_SUITE must be one of …"
```

## Quyết định thay chủ shop

1. **Id CRM = UUID v5 cố định của id fixture** (không để CRM tự sinh): spec tính được id CRM mà không cần gọi CRM, chạy
   lại seed là upsert. Dễ đảo ngược (đổi script + seed, không đụng dữ liệu thật).
2. **Script chạy bằng `npx jiti`**, không bằng `node` như các script khác: `fixture.ts` import không đuôi tệp; sửa
   fixture.ts thì đụng mã chạy. jiti có sẵn trong `node_modules`.
3. **Một cấu hình `playwright.crm.config.ts` chọn bộ bằng `CRM_E2E_SUITE`** (chromium/promo/webkit), dùng lại nguyên
   testDir/projects/biến của ba cấu hình có sẵn, chỉ đổi cổng, thư mục dữ liệu và nguồn. Flash sale của CRM tắt
   (`FLASH_SALE_ENABLED=0`) vì là đợt 2; bộ promo vẫn giữ `PROMO_FLASH_ENABLED=1` (cờ khuyến mãi cũ của website, khác
   cờ) như bộ promo hiện nay.
4. **Cách dừng/bật CRM trong spec là lệnh của người chạy** (`CRM_API_STOP_CMD`, `CRM_API_START_CMD`); thiếu thì spec tự
   `skip` có lý do — không đoán cách chạy CRM của bể. Lệnh chạy với `stdio: ignore` để không in tên máy/khóa.
5. **Trang kết quả lúc CRM ngừng = trạng thái "đang tiếp nhận"** như hiện nay khi nguồn chưa trả lời (intent `PROCESSING`,
   `CheckoutResult.tsx`); «Cảm ơn» chỉ kiểm sau khi CRM nhận đơn. Spec đòi CRM sẵn sàng lại trong 80 s kể từ lúc đặt
   (lịch gửi lại +30/+90/+210 s, vòng hàng đợi 30 s), nếu không nó báo lỗi môi trường thay vì lỗi website.
6. **externalRef lấy từ kho của chính website** (`commerce.sqlite`, theo `intent` trên URL trang kết quả), chỉ đọc; "đúng
   một đơn" kiểm bằng `GET /api/v1/web/orders/{externalRef}` + đếm id riêng trong `webOrderChanges` từ một phút trước,
   kiểm lại sau 35 s nữa (sau thêm một vòng gửi lại).
7. **FS11 để `test.skip`** ghi lý do (đợt 2, chờ chủ shop), không bỏ hẳn, để đóng mốc thấy nó còn nợ.
8. **Không xuất chiến dịch, banner, bộ phối, hãng, flash** trong bản 1 của định dạng: ở CRM mode chúng do CRM quản; ghi
   cách sửa test ở bảng mã cứng.

## Việc phát hiện thêm

1. **(Đã xong ở Task 516w, 27/11: CRM Task 516 + `measureOf` trong `src/server/crm/mapping.ts`.)** **Kích thước (cm) chưa có ở CRM mode**: `src/server/crm/mapping.ts` không đọc kích thước, nên `product-measure.spec.ts`
   và chỗ hiện số cm sẽ đỏ ở nguồn CRM. Cần: trường kích thước trong `WebProduct` (hợp đồng CRM) + mapping website. Ghi
   cho điều phối M5; không làm ở task này.
2. **WB02 chưa có e2e "đổi ở CRM thì website đổi"**: cần một bước đổi giá/tồn qua API admin của CRM giữa test (hoặc lệnh
   seed nhận tệp thứ hai). Đề xuất cho phiên CRM: `crm seed-web-fixture` chạy lại với tệp đã sửa giá là đủ.
3. **Mã `ELIMAZTHU10` hết hạn 2027-01-01** (giá trị cứng ở `promotions/source.ts`): sau ngày đó bộ promo đỏ ở cả hai
   nguồn. Nên đổi sang mốc tương đối theo giờ máy như `TEST-FLASH-*` (đụng mã chạy fixture → cần OK).
4. **WB09 chưa có e2e**: seed có thể thêm một biến thể `discontinued` (bản 2 của định dạng) để kiểm "món ngừng bán bị
   từ chối" trên trình duyệt.
5. **Số test đỏ mong đợi ở CRM mode lớn** (bảng mã cứng phủ ~40 spec): việc sửa bằng helper nên là một task riêng trước
   đóng mốc, nếu không Step 2 của kế hoạch không thể "so với main" một cách có nghĩa.

## Reviewer

Agent general-purpose độc lập, đọc `git diff --cached` và tệp này (không chạy Playwright).

- **Vòng 1: CHƯA ĐẠT.** (1) Spec import script có `import.meta` → Playwright (CommonJS) không nạp được, làm hỏng mọi bộ
  e2e → đã tách `scripts/fixture-uuid.ts`, thêm test canh. (2) Lúc CRM ngừng, intent ở `PROCESSING`, trang không hiện
  «Cảm ơn» → spec kiểm «Đang tiếp nhận đơn»/«Kết quả vẫn đang được xác minh», «Cảm ơn» chỉ sau khi CRM nhận đơn.
  (3) `stopped` đặt sau lệnh dừng → đã đặt trước. (4) Lịch gửi lại so với khung 2 phút → ghi chú và kiểm "CRM sẵn sàng
  lại trong 80 s". Ý nhỏ: hậu tố slug trùng, slug danh mục rỗng, `PROMO_FLASH_ENABLED` → đã ghi vào đặc tả/quyết định.
- **Vòng 2: ĐẠT.** Reviewer chạy babel transform của Playwright ở dạng CommonJS trên spec và `fixture-uuid.ts`: biên dịch
  được; tiêu đề `h1` và thời gian chờ đúng; không còn lỗi về tính đúng. Đã kiểm: UUID v5 đúng RFC, dữ liệu xuất đúng
  fixture, đặc tả khớp `FixtureExport`, SQL khớp bảng `intents`, phân trang `webOrderChanges` đúng hợp đồng, khóa
  dịch vụ chỉ ở môi trường/máy chủ, không in ra, không có dữ liệu cá nhân.
