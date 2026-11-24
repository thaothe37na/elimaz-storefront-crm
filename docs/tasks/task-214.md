# Task 214 (M5-31): Vận chuyển qua CRM; ẩn hai mục trong admin

Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 214», QĐ19, QĐ41, Task 450.
Làn L5 (WEBSITE), sau 212 (`1727078`). Nhánh `crm/m5`, worktree `apps/storefront-crm`. Hợp đồng: `webShippingCarriers`,
`webShippingQuote`, `webDeliveryEstimates` (CRM Task 198). Vùng tiền (phí ship).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`: lựa chọn giao hàng và phí ship ở trang đặt hàng lấy từ CRM (`webShippingQuote`: **một**
lựa chọn — lựa chọn đầu của CRM: hãng ưu tiên, không có thì hãng rẻ nhất còn báo được, không hãng nào thì phí dự phòng
của shop; xem quyết định 0); danh sách
hãng (`carrierCatalog`) từ `webShippingCarriers`; số ngày giao theo tỉnh từ `webDeliveryEstimates`; lưu cài đặt hãng ở
website trả 409 `managed_in_crm`. Bỏ móc test `crmShipping` của Task 212. Không gọi Nhanh trên đường này; chế độ
`nhanh`/`fixture` giữ nguyên. Không đổi giao diện.

**"Ẩn hai mục trong admin": Bỏ theo lệnh chủ shop: không sửa admin** (chủ shop 21/11, Task 450: không sửa
`apps/admin`, không worktree `apps/admin-crm`). Hai mục ("Yêu cầu về đơn hàng", "Hãng giao hàng trên web") nằm trong app
admin, không nằm trong website. Phía website chỉ làm phần kế hoạch giữ lại: lưu cài đặt hãng ở website khi nguồn CRM →
409 `managed_in_crm`; `GET /api/admin/carriers` báo `source: "crm"` và đọc hãng từ CRM. 410 `moved_to_crm` cho mọi
đường ghi `/api/admin/*` là việc của Task 465 (QĐ41).

## Cách website đang xử lý khi không tính được phí (ghi trước khi sửa, QĐ19)

- Nguồn (Nhanh) lỗi hay không trả lời → `shipping-options` trả **503 `CRM_UNAVAILABLE`** → trang đặt hàng hiện
  «Chưa tải được dịch vụ và phí giao. Thông tin đã nhập vẫn được giữ.» + nút «Thử lại», chưa đặt được
  (`Checkout.tsx` `shippingState === "error"`).
- Nguồn trả lời nhưng không có dịch vụ nào → **`options: []`** → «Chưa có dịch vụ giao phù hợp địa chỉ này. Kiểm tra lại
  địa chỉ hoặc liên hệ ELIMAZ.» + nút Zalo.

Đường CRM giữ đúng hai cách này: CRM 503 `retry_later` (mọi hãng lỗi, shop chưa nhập phí dự phòng), CRM ngừng, quá
hạn, trả lời hỏng → 503 `CRM_UNAVAILABLE` (cách 1); CRM trả `options: []` → `[]` (cách 2).

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `src/server/crm/shipping.ts` (mới) | `requestShippingQuote` (giữ thứ tự CRM; bỏ dòng phí không phải số nguyên đồng, âm, quá 10 triệu, hãng không tên — không lấy `carrierKey` làm tên; log số dòng bỏ; mọi dòng bị bỏ → `bad_response`; tối đa một dòng `preferred`; phí dự phòng → nhãn `ESTIMATED_CARRIER`/`ESTIMATED_SERVICE`; không trả lời → `CrmShippingError`); `MAX_WEIGHT_GRAMS`/`MAX_VALUE` (giới hạn hợp đồng); `mapCarriers` (mã số ổn định từ `accountId`, `preferred: true` cho hãng ưu tiên đầu); `mapEstimates` (trung vị → `minDays = floor`, `maxDays = ceil`; bỏ ≤ 0, > 60); `cachedRead` (giữ giá trị cũ khi CRM không trả lời, log mã lỗi, thử lại sau 30 s); `createCrmShipping` (hãng 60 s, ngày giao 1 giờ) |
| `src/server/crm/source.ts` | Runtime mỗi thư mục có `shipping`; `crm.shipping`; `carrierCatalog` → `webShippingCarriers` (lỗi → `CRM_UNAVAILABLE`); `deliveryEstimate(cityId)` → mã tỉnh CRM → bản ngày giao đã đọc; `shippingChoices` dạng Nhanh không dùng ở crm |
| `src/server/crm/mapping.ts` | `mapCrmLocations` thêm `provinceCode(cityId)` |
| `src/server/commerce/service.ts` | `shippingOptionsCrm` (mã tỉnh/phường CRM, cân từ biến thể CRM hoặc 500 g, `value = cod =` tiền hàng đã hiện; quá 100 kg hay 1 tỷ → `[]`, không hỏi CRM; chỉ lựa chọn đầu của CRM; miễn phí ship theo ngưỡng của website; lưu bản ghi `shipping` có `crm`, không `carrier`); `ShippingRecord.carrier` thành tùy chọn + `crm`; đường Nhanh từ chối bản ghi không có `carrier` (`REQUOTE_REQUIRED`); bỏ `Config.crmShipping`; `carrierCatalog` thành async |
| `src/server/commerce/source.ts` | `carrierCatalog` có thể trả Promise; `CarrierCatalogEntry.preferred?` |
| `src/server/shipping/carrier-settings.ts` | `saveCarrierSettings(..., source)`: `"crm"` → 409 `managed_in_crm`, không ghi tệp; `crmCarrierSettings(rows)` (mọi hãng CRM bật, hãng ưu tiên tích, revision 0, `source: "crm"`) |
| `src/server/admin/http.ts`, `src/app/api/admin/[...path]/route.ts` | API admin **của website**: `commerceSource`; `GET carriers` ở crm → hãng từ CRM, `source: "crm"`, CRM không trả lời → 503; `POST carriers/save` → 409 `managed_in_crm` trước khi đọc thân; `carrierCatalog` được `await` |
| `tests/support/fake-crm.ts` | `state.shipping` (hãng — lặp `accountId` cho mỗi dịch vụ như CRM thật, `fails`, phí dự phòng, ngày giao); `webShippingCarriers` (một dòng mỗi tài khoản), `webShippingQuote` (như CRM: kiểm giới hạn hợp đồng → 400; ưu tiên rồi rẻ; không hãng → dự phòng hay 503 `retry_later`), `webDeliveryEstimates` |
| `src/server/crm/orders.test.ts` | Bỏ móc `crmShipping`; hãng 30.000 ₫ đặt trên CRM giả; ca "CRM ngừng lúc báo giá" ngừng sau bước phí ship |
| `src/server/crm/catalog-sync.test.ts` | `carrierCatalog` nay đọc CRM (rỗng trong CRM giả) |
| `src/server/crm/shipping.test.ts` (mới) | 23 test |

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, component/CSS, chữ trên giao diện có sẵn.

Commit riêng trước task (`43f8f5e`): đồng bộ hợp đồng CRM (Task 489 thêm `WebProduct.createdAt`,
`WebCatalogChanges.serverTime`; CRM giả gửi `serverTime`) — `npm test` đỏ ở bước `crm-contract --check` vì `main` của
CRM đã đổi; không đổi hành vi.

## Test

Chạy được (vitest, CRM giả là máy chủ HTTP thật), `src/server/crm/shipping.test.ts` (23) [WB01]:

- Thứ tự hãng có ưu tiên: CRM có SPX 25.000, Best 28.000, Viettel Post 32.000 (ưu tiên) → một lựa chọn Viettel Post
  32.000, tích sẵn (không phải SPX rẻ hơn); mã tài khoản, khóa hãng không ra trình duyệt; CRM chỉ nhận
  tỉnh/phường/cân/tiền (không tên, SĐT, số nhà); kết quả qua lược đồ `shippingOptionsSchema` của trình duyệt.
- Hãng ưu tiên có hai dịch vụ (32.000, Hỏa tốc 55.000) → dịch vụ rẻ của hãng ưu tiên.
- Cân: biến thể CRM 900 g × 2 + biến thể không cân 500 g; 17 × 6 kg = 102 kg → `[]`, không hỏi CRM; 96 kg hỏi bình thường.
- Một hãng lỗi vẫn có hãng còn lại: Viettel (ưu tiên) lỗi → SPX 25.000 không tích; SPX cũng lỗi → Best.
- Mọi hãng lỗi, có phí dự phòng 35.000 → một lựa chọn «Giao hàng tiêu chuẩn» / «ELIMAZ chọn hãng phù hợp» 35.000;
  báo giá 935.000; đặt hàng → CRM nhận `shippingFee` 35.000, `quoted.grandTotal` 935.000.
- Mọi hãng lỗi, không phí dự phòng (503 `retry_later`) → 503 `CRM_UNAVAILABLE` (hành vi cũ); CRM ngừng → như vậy.
- CRM trả danh sách rỗng → `[]` (hành vi cũ "chưa có dịch vụ").
- Dòng vô lý bị bỏ (phí âm, lẻ, chuỗi, quá 10 triệu, hãng không tên — khóa hãng không thành tên); dòng dùng được đầu
  tiên được đưa ra; hai dòng ưu tiên → chỉ dòng đầu tích; mọi dòng hỏng → 503 (không đổ cho địa chỉ).
- Miễn phí ship theo ngưỡng của website (500.000): phí 0, `fullFee` 32.000, báo giá phí 0.
- Đổi địa chỉ sau khi chọn → `SHIPPING_OPTION_INVALID` như cũ; phường CRM không có → `INVALID_INPUT`, không hỏi CRM.
- Danh sách hãng: hãng CRM, ưu tiên đánh dấu; `crmCarrierSettings`; một lần hỏi trong 60 s (cả ở giây 45), hỏi lại sau
  60 s; CRM ngừng → giữ danh sách cũ; chưa đọc lần nào và CRM ngừng → 503.
- Ngày giao: tỉnh 01 trung vị 2,4 → 2–3 ngày; tỉnh không có → `undefined`; trang đặt hàng giữ lời hứa đã công bố
  (giống chế độ fixture).
- Mảnh lẻ: trả lời không có `options` là lỗi; `mapEstimates`; `carrierNumber` ổn định, khác nhau.
- Cài đặt hãng: lưu ở website khi nguồn crm → 409 `managed_in_crm`, không ghi tệp; nguồn khác lưu như cũ; API admin của
  website ở crm: `GET carriers` → `source: "crm"`, `enabled`, `preferred` từ CRM; `POST carriers/save` → 409
  `{error: {code: "managed_in_crm"}}`, không tệp, thân sai dạng cũng 409; CRM không trả lời → 503.

`orders.test.ts` (43) chạy với phí ship lấy từ CRM giả qua `webShippingQuote` (không còn móc).
Đường cũ (`nhanh`, `fixture`): `tests/carrier-settings.test.ts`, `tests/admin.test.ts`, `tests/commerce.test.ts` và cả
bộ đạt nguyên.

Kiểm đột biến (sửa tạm, chạy `shipping.test.ts` + `orders.test.ts`, trả lại): lượt 1 12/13 bị
bắt (sau khi thêm bước "giây 45"). Lượt 2 (sau review) 5/6: bỏ "chỉ một lựa chọn", bỏ giới hạn 100 kg, bỏ "mọi dòng
hỏng → 503", lấy lại `carrierKey` làm tên, bỏ trần 10 triệu — bị bắt; bỏ 409 sớm ở API admin — sống, vô hại
(`saveCarrierSettings` từ chối `crm` trước khi đọc dữ liệu, kết quả vẫn 409, không ghi tệp).
Lượt 1, bị bắt: bỏ nhánh `shippingOptionsCrm`; bỏ chỉ-một-ưu-tiên; bỏ miễn phí ship; bỏ 409 `managed_in_crm`; bỏ lọc phí âm; bỏ
lọc phí lẻ; bỏ hạn 60 s; lỗi làm mất danh sách cũ; bỏ nhánh crm của `GET carriers`; bỏ `preferred` ở lựa chọn; bỏ ngày
giao theo tỉnh. Lượt 1, còn sống (vô hại): kiểm `locationCode` trong `shippingOptionsCrm` — `validateRecipient` đã từ chối cùng
địa chỉ trước đó (cùng bảng mã), giữ làm lớp phòng thủ.

## Bằng chứng

```
$ npm run typecheck   → tsc --noEmit, không lỗi
$ npm run lint        → Checked 423 files in 49ms. No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  87 passed (87)
      Tests  691 passed (691)
```

## Quyết định thay chủ shop

0. **Chỉ đưa ra một lựa chọn giao hàng ở crm** (reviewer lượt 1, mục 1): hợp đồng `webCreateOrder` mang phí ship
   nhưng **không** mang hãng/dịch vụ (`additionalProperties: false`), nên nếu khách chọn hãng rẻ (SPX 25.000) thay hãng
   ưu tiên (Viettel 32.000), CRM chỉ thấy phí 25.000 và nhân viên có thể gửi bằng Viettel — shop chịu phần chênh, khách
   thấy hãng khác hãng đã chọn. Website đưa ra lựa chọn đầu của CRM (hãng ưu tiên; nó lỗi thì rẻ nhất còn báo được;
   không hãng nào thì phí dự phòng). Giống mặc định chủ shop đặt 11/11 (chỉ Viettel Post bật). Đảo ngược: bỏ
   `.slice(0, 1)` trong `shippingOptionsCrm` **sau khi** CRM thêm trường hãng/dịch vụ vào `WebOrderRequest` (việc phía
   CRM, cần chủ shop OK).
1. **Không hãng nào báo được và shop chưa nhập phí dự phòng → 503 như hôm nay khi không tải được phí** (QĐ19): khách
   thấy «Chưa tải được dịch vụ và phí giao…» + «Thử lại», chưa đặt được; website không tự đặt một con số phí.
2. **Nhãn cho phí dự phòng** (CRM không gửi tên hãng): «Giao hàng tiêu chuẩn» / «ELIMAZ chọn hãng phù hợp», đặt ở chỗ
   tên hãng/dịch vụ có sẵn (không thêm khối, không đổi bố cục). Hiện tích hợp hãng tạm dừng nên khách sẽ luôn thấy dòng
   này khi shop đã nhập phí dự phòng. Hằng `ESTIMATED_CARRIER`/`ESTIMATED_SERVICE`, đổi một chỗ. **Cần chủ shop duyệt
   chữ** (hoặc mockup nếu muốn cách hiện khác) trước đêm mở.
3. **Cài đặt hãng của website không áp ở crm**: CRM đã lọc hãng hiện và chọn hãng ưu tiên; website giữ thứ tự CRM và
   đánh dấu `preferred` từ CRM, không đọc `carrier-settings.json`, không báo Telegram "hãng bật không báo được phí".
4. **CRM ngừng hẳn thì khách không lấy được phí ship** (như Nhanh ngừng hôm nay); hàng đợi đơn của Task 212 chỉ cứu đơn
   khi CRM ngừng sau bước phí ship (phí đã lưu 10 phút). Không giữ phí cũ theo địa chỉ để đặt khi CRM ngừng (tiền đoán).
5b. **Giỏ quá giới hạn báo phí của CRM** (> 100 kg hay > 1 tỷ đồng, hợp đồng `webShippingQuote`): không hỏi CRM, trả
   `[]` → khách thấy «Chưa có dịch vụ giao phù hợp… liên hệ ELIMAZ» + Zalo (shop xử lý tay); không đoán phí, không cắt
   cân (cắt cân sẽ thu thiếu phí).
5. **COD gửi CRM = tiền hàng đã hiện** (chưa có phí; CRM làm tròn lên 500.000 khi báo phí), `value` cũng vậy; cân lấy
   từ biến thể CRM, thiếu thì 500 g (như đường Nhanh).
6. **Ngày giao theo tỉnh của CRM chỉ có ở tầng dữ liệu** (`source.deliveryEstimate`): trang sản phẩm/đặt hàng vẫn hiện
   lời hứa đã công bố (chủ shop 27/10: 3–5 ngày mọi tỉnh), như đường Nhanh hiện nay. Hiện số theo tỉnh là đổi giao diện
   → **Cần mockup** + OK riêng.
7. **Mã số hãng cho API admin của website** = 28 bit đầu sha256(`accountId`) + 1: chỉ để hiện; lưu bị từ chối nên không
   có chỗ dùng sai.
8. **Đồng bộ hợp đồng CRM (Task 489) thành commit riêng** để `npm test` xanh; không đổi hành vi.

## Việc phát hiện thêm

- `npm test` của nhánh đỏ ngay khi `main` của CRM đổi hợp đồng web (bước `crm-contract --check` so với `../crm`); đã
  đồng bộ ở `43f8f5e`. Website chưa dùng `serverTime`/`createdAt` (Task 489 phía website: bản sao đầu lấy mốc
  `serverTime`, sắp xếp "Mới nhất") — cần một task website.
- `shippingOptions` ở crm vẫn kiểm tồn bằng số của bản sao (`priced(lines)` mặc định `checkStock`), như Task 212 để lại;
  báo giá và đặt hàng thì để CRM quyết. Số lượng > mức "còn hàng" của bản sao sẽ bị chặn ở bước phí ship; xem lại ở
  Task 218.
- `biome check` (định dạng) báo sẵn ở vài tệp không thuộc task (`CareerOpenings.tsx`, `HomeLooks.tsx`,
  `bo-phoi/[slug]/page.tsx`, thứ tự import `catalog-sync.test.ts`); lệnh `lint` của dự án (`biome lint`) sạch.

## E2E viết sẵn, chưa chạy

Không thêm spec mới: môi trường e2e với CRM (seed, cổng 4185, `COMMERCE_SOURCE=crm`) là Task 218; trình duyệt không
chặn được lời gọi máy chủ → CRM nên các ca ở trên chỉ kiểm được bằng vitest với CRM giả. Phí ship là vùng tiền nên lúc
đóng mốc chạy đủ ba bộ (chủ shop 24/11): `npx playwright test`, `npx playwright test -c playwright.promo.config.ts`,
`npx playwright test -c playwright.webkit.config.ts`. Task 218 cần thêm ca với CRM thật: hãng ưu tiên tích sẵn, dòng
phí dự phòng, CRM 503 → «Chưa tải được dịch vụ…».

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, kế hoạch, hợp đồng, mã CRM thật
`apps/crm/internal/httpapi/web/shipping.go`, `webcarriers.go`; chạy tsc, vitest 190/190).
**Lượt 1 — KẾT LUẬN: CHƯA ĐẠT**:

1. [phải sửa] Hãng khách chọn không tới CRM (`WebOrderRequest` không có trường hãng) → khách trả phí hãng rẻ, shop gửi
   hãng đắt → **đã sửa**: chỉ một lựa chọn (quyết định 0), test "không phải SPX rẻ hơn", "hãng ưu tiên lỗi → rẻ nhất".
2. [nên sửa] Giỏ > 100 kg → CRM 400 → 503 mãi → **đã sửa** (quyết định 5b), CRM giả kiểm giới hạn hợp đồng, test.
3. [nên sửa] Mọi dòng bị lọc → `[]` đổ cho địa chỉ, không log → **đã sửa** (503 `bad_response`, log số dòng bỏ), test.
4. [nên sửa] Lỗi đọc hãng/ngày giao bị nuốt → **đã sửa** (log mã lỗi, không thân, không khóa).
5. [nên sửa] Hãng không tên hiện `carrierKey` cho khách → **đã sửa** (bỏ dòng), test.
6. [nên sửa] CRM giả một dòng mỗi hãng, CRM thật một dòng mỗi dịch vụ, mọi dịch vụ của hãng ưu tiên đều `preferred` →
   **đã sửa** (CRM giả lặp `accountId`), test hai dịch vụ.
7. [ghi chú] COD chưa gồm phí/giảm: đã ghi ở quyết định 5.
8–13. [ghi chú] `carrier` tùy chọn an toàn (đường Nhanh từ chối bản ghi không `carrier`); tiền đạt; QĐ19 tương đương;
   bộ đệm đạt; API admin đạt (nhỏ: thân hỏng trả 400 trước 409 → **đã sửa**, 409 trước khi đọc thân); riêng tư đạt.
14. [ghi chú] Thiếu ca 400/429/nhiều dịch vụ/mọi dòng hỏng/không tên → đã thêm (429 đi cùng nhánh 503 như 400).

**Lượt 2 (xem lại phần sửa) — KẾT LUẬN: ĐẠT** (tsc sạch; vitest `src/server/crm tests/carrier-settings.test.ts
tests/admin.test.ts tests/commerce.test.ts` 217/217). Bảy mục của lượt 1 sửa đúng, có test; không hồi quy tiền, đường
Nhanh/fixture, riêng tư. Còn [ghi chú], không chặn:
- Hãng ưu tiên lỗi lúc báo phí → khách trả phí hãng rẻ hơn mà CRM vẫn không biết hãng: chờ chủ shop (quyết định 0), hết
  hẳn khi `WebOrderRequest` có trường hãng.
- Giỏ > 100 kg hiện câu «Chưa có dịch vụ giao phù hợp địa chỉ này…» (đổ cho địa chỉ; có nút Zalo). Đổi chữ cần mockup.
- Chưa có test nhánh giá trị > 1 tỷ và test thân JSON hỏng cho 409 sớm (để Task 218/M5-38).
