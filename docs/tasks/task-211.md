# Task 211 (M5-28): Nguồn danh mục CRM cho website

Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 211», Phần F. Làn L5 (WEBSITE),
sau 210 (`fddf368`). Nhánh `crm/m5`, worktree `apps/storefront-crm`. Hợp đồng: `contracts/crm-openapi.yaml` (đã sinh ở
Task 210 từ `apps/crm` main; phần `webCatalog*`, `webAvailability`, `webSold30d`, `webLocations` của CRM Task 190/191).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`, website lấy danh mục từ CRM qua bản sao cục bộ (`crm.sqlite` trong thư mục dữ liệu), giữ
bằng luồng thay đổi của CRM; không gọi Nhanh trên đường này. `COMMERCE_SOURCE` khác (hoặc trống) giữ nguyên đường cũ.
Không đổi giao diện shopper.

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `src/server/commerce/source.ts` (mới, commit 1) | Kiểu `CommerceSource`: đúng các hàm `service.ts` dùng (`catalog`, `liveAvailable`, `sourceVariant`, `addresses`, `validLocation`, `shippingChoices`, `carrierCatalog`, `createOrder`, `findOrder`, `orderProjection`, `promotions`, `deliveryEstimate`, `depotId`, `sourceName`) |
| `src/server/nhanh/source.ts` (commit 1) | `createNhanhSource(): CommerceSource`; thêm `depotId`, `sourceName` (cùng giá trị `openNhanh` vẫn gán) — không đổi hành vi |
| `src/server/crm/settings.ts` (mới) | `crmSettings()` chuyển từ `site/config.ts` (kiểu đổi tên `CommerceSourceName`); thêm `commerceMode()` |
| `src/server/crm/store.ts` (mới) | Bản sao SQLite: `crm_products` (JSON nguyên của CRM), `crm_variants` (chỉ mục biến thể → mẫu), `crm_state`; thay cả danh mục trong một transaction |
| `src/server/crm/catalog-sync.ts` (mới) | Đồng bộ: trống → tải cả danh mục theo trang 200; mỗi 15 s `changes?since=until−30s` → `products?ids=` (≤ 100/lần) → ghi đè, mã CRM không trả nữa thì gỡ; `hasMore` → hỏi tiếp, `until` đứng yên → tải lại cả; phân loại 5 phút và địa giới 1 ngày có `ETag`; đã bán 30 ngày 10 phút; CRM không trả lời → vẫn phục vụ bản sao, quá 10 phút không đồng bộ được danh mục → một tin Telegram (lần sau chỉ sau khi đã hồi) |
| `src/server/crm/mapping.ts` (mới) | `WebProduct` → `PublicProduct`; `safeArticleHtml`; `crmVariantView`; `mapCrmLocations` |
| `src/server/crm/source.ts` (mới) | `createCrmSource(settings, client): CommerceSource` — danh mục, `liveAvailable` (nhớ 5 s), `sourceVariant`, `addresses`, `validLocation`, `article(productId)`; phần đơn/vận chuyển trả `CRM_NOT_READY`; khuyến mãi trả rỗng |
| `src/server/commerce/service.ts` (commit 2) | `mode: "crm"` → `openCrm()`; `toCommerceError` nhận `CrmSourceError` (`CRM_NOT_READY`/`CRM_UNAVAILABLE` → 503); nguồn CRM `readOnly: true` nên đặt hàng trả `CHECKOUT_PAUSED` tới Task 212; ở chế độ crm không khôi phục/gửi lại/báo intent Nhanh cũ (`recoverStuck`, `recoverNhanh`) |
| `src/app/commerce/v1/[...path]/route.ts`, `src/server/commerce/read.ts` | Chế độ theo `commerceMode()`: chỉ `COMMERCE_SOURCE=crm` đổi đường; mọi giá trị khác → `COMMERCE_MODE` y như cũ |
| `src/server/site/config.ts` | Bỏ phần CRM (đã chuyển); `siteConfig()` không đổi |
| `tests/support/fake-crm.ts` | Thêm mặc định `webCatalogTaxonomy`, `webLocations` (ETag/304), `webSold30d`, `webAvailability`; state `taxonomy`, `sold`, `locations`, `lowStock` |
| `tests/support/crm-catalog.ts` (mới) | Mẫu `WebProduct` mã cố định |
| `src/server/crm/{mapping,catalog-sync,commerce-crm}.test.ts` (mới), `src/server/crm/__golden__/crm-product.json` (tệp vàng) | 68 test |
| `biome.json` | Bỏ qua `src/server/crm/__golden__` (formatter từng nén tệp vàng) |
| `.env.example` | `CRM_REQUIRE_IMAGES=1` |

Không chạm: `apps/storefront`, `apps/admin`, giao diện (component, CSS), các chỗ khác còn đọc `COMMERCE_MODE`
(admin route, engagement, birthday, promotions/source — thuộc Task 212–215, 463–465).

Ánh xạ (mapping.ts), theo luật của bản chiếu Nhanh để shopper thấy cùng kiểu trang:
- Chỉ mẫu `status = active`; biến thể hiện khi `status = active` **và** `sellable` và có màu, size. `discontinued`
  thắng cả khi CRM vẫn gửi `sellable: true` [WB09]. Hết hàng (`available: false`) vẫn hiện, số 0.
- Mã: mẫu `crm-model-<uuid>`, biến thể `crm-<uuid>`, danh mục `crm-cat-<uuid>`; slug `slugify(tên)-slugify(mã)`, trùng thì
  thêm 8 ký tự đầu của uuid.
- Ảnh: mỗi ảnh lấy bản rộng nhất (`images[].variants[].{width, format, url}`, chỉ https, ưu tiên WebP khi bằng chiều
  rộng); ảnh có màu cho màu đó, ảnh chung cho màu không có ảnh riêng (như Nhanh); next/image tự thu theo
  `media/photo-sizes`. Không ảnh → không hiện (chủ shop 22/10), `CRM_REQUIRE_IMAGES=0` để hiện.
- `shortDescription` → đoạn chữ thường (tách dòng). Thuộc tính → `specs` theo `position`; "Xuất xứ" → `origin`,
  "Thương hiệu" → `brand`; màu/size bỏ.
- Danh mục: danh mục sâu nhất trong `categoryIds`; cây và "sắp ra mắt" theo phân loại CRM.
- `soldRecently` = tổng `sold-30d` theo mẫu. `articleHtml` giữ riêng (`article(productId)`), không vào `PublicProduct`.

## Test

Chạy được (vitest, CRM giả là máy chủ HTTP thật):

- `src/server/crm/mapping.test.ts` (29): tệp vàng một sản phẩm mẫu; draft/discontinued ẩn; biến thể ngừng/không bán ẩn
  [WB09] (kể cả `discontinued` + `sellable: true`); hết hàng còn hiện với 0; ảnh theo màu/chung/rộng nhất, URL không
  https bị bỏ; không ảnh → ẩn; danh mục sâu nhất, cây, sắp ra mắt; slug duy nhất; bài viết giữ riêng; `safeArticleHtml`:
  `<script>` đã thoát giữ nguyên, `<picture>` có `srcset` giữ nguyên (R12), `<script>`/`onerror=`/`javascript:`/
  `<iframe>`/`style=` thật → rỗng, cả các dạng lách `<img/onerror=…>`, `jav&#x61;script:`, `jav&#97;script:`,
  `java<tab>script:`, `java&Tab;script:`, ` JaVaScRiPt:`; `crmVariantView`; địa giới mã số.
- `src/server/crm/catalog-sync.test.ts` (23): 450 sản phẩm → bản sao 450 (3 trang 200/200/50, cursor đúng); trước bản
  sao đầu → lỗi, không rỗng; trang lỗi giữa chừng → không nửa bản sao; đổi giá ở CRM giả → sau một nhịp giá mới [WB02];
  `since` = mốc −30 s rồi `until − 30 s`, không gọi trước 15 s; mã bị gỡ; 250 mã → 100/100/50; `hasMore`; `until` đứng
  yên → tải lại cả; CRM ngừng → bản sao vẫn phục vụ, đúng một tin sau 10 phút, tin thứ hai chỉ sau khi hồi rồi ngừng lại
  [WB14]; 503 liên tục cũng tính là ngừng; nhịp 5 phút/10 phút/1 ngày, gửi `If-None-Match`, 304 giữ bản cũ; đã bán cộng
  theo mẫu; `sourceVariant` của biến thể ngừng → null [WB09]; `liveAvailable` hỏi CRM, nhớ 5 s, `low` → 3, CRM ngừng →
  lỗi; địa giới, `validLocation`; chưa có địa giới mà CRM lỗi → hỏi lại tối đa mỗi 30 s; một nhịp không có gì đổi
  không làm dựng lại danh mục (revision giữ nguyên); bài viết; phần chưa sẵn trả `CRM_NOT_READY`; mọi lời gọi chỉ `/api/v1/web/*` với khóa.
- `src/server/crm/commerce-crm.test.ts` (16): `commerceMode` 9 ca (chỉ `crm` đổi đường; còn lại `COMMERCE_MODE` y như cũ);
  `createCommerce` chế độ crm: danh mục đúng `productSchema`, không lộ `sourceModelId` [WB02]; giỏ báo biến thể ngừng là
  không còn [WB09]; CRM ngừng → danh mục và địa chỉ vẫn từ bản sao [WB14]; chưa có bản sao → 503 `CRM_UNAVAILABLE`;
  thiếu cấu hình → 503; đặt hàng → `CHECKOUT_PAUSED`, CRM giả không nhận `webCreateOrder`; intent Nhanh cũ đang
  PROCESSING trong cùng thư mục dữ liệu → `recoverStuck` trả 0, intent giữ nguyên (không `resentAt`, không `alertedAt`).
- `COMMERCE_SOURCE=nhanh` / đường cũ: toàn bộ test cũ (26 tệp có Nhanh, 238 test sau commit 1) vẫn đạt nguyên.

Kiểm đột biến (sửa tạm rồi trả lại, mỗi đột biến làm đỏ ít nhất một test): bỏ gỡ mã không trả; bỏ ngưỡng 10 phút; bỏ
"chỉ báo một lần"; `safeArticleHtml` trả nguyên; bỏ điều kiện `status` biến thể / mẫu; bỏ hạn 5 s của `liveAvailable`;
bỏ "until đứng yên → tải lại"; nguồn CRM `readOnly: false`.

## Bằng chứng

```
$ npm run typecheck        → tsc --noEmit, không lỗi
$ npm run lint             → Checked 418 files … No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  85 passed (85)
      Tests  625 passed (625)
$ npx vitest run src/server/crm   → Test Files 5 passed (5), Tests 116 passed (116)
```

Commit 1 (`bdc3602`): typecheck sạch, lint sạch, 26 tệp test có Nhanh: 238/238.

## Quyết định thay chủ shop

1. **Không hiện `articleHtml` trên trang chi tiết — Cần mockup.** Kế hoạch đòi "articleHtml hiện đúng trên trang chi
   tiết"; đó là thay đổi giao diện shopper chưa có mockup chốt. Phần dữ liệu đã xong: nguồn CRM giữ bài viết theo mẫu
   (`article(productId)`), lọc an toàn (`safeArticleHtml`) và test `<picture>`/`srcset`, `<script>` đã thoát. Hiển thị
   (và mở CSP `img-src` cho máy chủ tệp CRM, vì ảnh trong bài viết đi thẳng, không qua next/image) làm sau khi chốt mockup.
2. **Lưới an toàn cho bài viết:** website vẫn hiện nguyên HTML CRM dựng, nhưng nếu có thứ CRM đúng không bao giờ gửi
   (`<script>`, `<iframe>`, `on…=`, `style=`, `javascript:`…) thì không hiện bài viết (chỉ ghi mã sản phẩm vào log). Dễ
   đảo: một hàm.
3. **Số còn:** CRM chỉ trả còn/hết (`low` = 1–3). Danh mục hiện "còn" = 20 (tối đa một dòng giỏ), không bao giờ bịa
   "Chỉ còn N"; `liveAvailable` lúc đặt hàng: `low` → 3, còn → 20, hết → 0. CRM kiểm tồn thật khi tạo đơn (Task 212).
4. **Đặt hàng tạm dừng ở chế độ crm** (`readOnly: true` → `CHECKOUT_PAUSED`) tới Task 212: không gửi gì đi đâu, không
   bao giờ rơi về Nhanh. Vận chuyển/hãng/đơn trả `CRM_NOT_READY` (503); khuyến mãi CRM trả rỗng (fail-closed; chiến dịch
   web cục bộ vẫn áp như cũ).
5. **Địa giới:** mã tỉnh/xã của CRM là chuỗi số → id số `Number(code)` mà form thanh toán đang gửi; `code()` đổi ngược
   cho Task 212/214. Mã không phải số bị bỏ.
6. **Mốc `since` của bản sao đầu** = giờ website lúc bắt đầu tải − 30 s (hợp đồng chưa có mốc máy chủ cho trang); sau đó
   dùng `until − 30 s` của CRM.
7. **Báo Telegram** tính từ lần đồng bộ danh mục tốt cuối (phân loại/địa giới vẫn lấy được không tính là "CRM trả lời"),
   chỉ một tin cho mỗi đợt ngừng; nội dung không có dữ liệu cá nhân hay khóa.
8. **`crmSettings()` chuyển sang `src/server/crm/settings.ts`** (theo gợi ý giao việc), kiểu tên nguồn đổi thành
   `CommerceSourceName` để `CommerceSource` là kiểu nguồn theo kế hoạch. `commerceMode()`: chỉ `COMMERCE_SOURCE=crm`
   đổi đường; `nhanh`/`fixture` ở `COMMERCE_SOURCE` không đè `COMMERCE_MODE` (admin, khuyến mãi, health vẫn đọc
   `COMMERCE_MODE`, đè một nửa sẽ làm hai phần nói chuyện với hai nguồn khác nhau — reviewer mục 3).
10. **Intent Nhanh cũ ở chế độ crm** (đơn gửi Nhanh trước khi chuyển, còn PROCESSING): để nguyên, không tra, không gửi
   lại, không báo; nhân viên xử lý trong Nhanh. Giữ được lượt gửi lại duy nhất nếu quay về `nhanh` (reviewer mục 2).
9. **Đồng bộ chạy nền**: hẹn giờ 15 s (unref) một lần cho mỗi thư mục dữ liệu, cộng một nhịp ngay khi dựng runtime
   (yêu cầu đầu tiên); một lượt một lúc. Ở dev, HMR có thể để lại hẹn giờ cũ chạy song song (an toàn: transaction). Hai container cùng thư mục dữ liệu sẽ cùng đồng bộ (an toàn: ghi trong transaction, WAL).

## Việc phát hiện thêm

- **Ảnh CRM qua next/image:** `next.config.ts` `images.remotePatterns` mới chỉ có `*.nvncdn.com`. Trước khi bật
  `COMMERCE_SOURCE=crm` thật phải thêm máy chủ tệp công khai của CRM (`FILES_PUBLIC_BASE_URL`), nếu không ảnh sản phẩm
  không hiện. Chưa sửa vì chưa biết tên miền triển khai (việc cấu hình đêm mở / Task 218).
- **"Mới nhất":** `WebProduct` của CRM không có ngày tạo, nên `listedAt` trống và "Mới nhất" theo thứ tự bản sao (mã
  uuid). Cần CRM thêm `createdAt` vào hợp đồng (oasdiff: chỉ thêm) hoặc chủ shop chấp nhận.
- **`measureCm`** (Dài/rộng/cao) không có trong `WebProduct`; khối "Kích thước" trang chi tiết sẽ trống với CRM.
- **Ảnh danh mục:** `WebCategory` không có ảnh; thẻ danh mục dùng ảnh mặc định.
- Các chỗ còn đọc thẳng `COMMERCE_MODE` (`api/admin`, `api/engagement`, `birthday/service`, `promotions/source`,
  `api/health`): ở chế độ crm vẫn hành xử theo `COMMERCE_MODE`; chuyển ở Task 212–215, 463–465.
- Đường dẫn sản phẩm đổi (slug CRM khác slug Nhanh `…-<id Nhanh>`): chuyển hướng URL cũ là Task 215. Slug trùng tên
  và mã giữa hai mẫu: đuôi uuid gán theo thứ tự mã, mẫu mới có thể "lấy" slug gốc của mẫu cũ — Task 215 nên ghim slug
  đã phát hành.
- Mốc `since` của bản sao đầu theo đồng hồ website: nên xin CRM trả mốc máy chủ (ví dụ header `Date` hoặc trường
  `asOf` trong `WebProductPage`, chỉ thêm) để không phụ thuộc đồng hồ.
- Giới hạn tần suất các điểm công khai gọi nguồn (`commerce/http.ts`) mới bật ở `nhanh`: Task 212 bật cho `crm`.
- Bộ lọc bài viết là danh sách chặn; trước khi hiện bài viết cần bộ lọc theo danh sách cho phép.

## E2E viết sẵn, chưa chạy

Không có. Kế hoạch Task 211 không đòi e2e riêng (bộ e2e đầy đủ với CRM là Task 218); ca giao diện duy nhất (bài viết
trên trang chi tiết) chờ mockup.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, `git show bdc3602`, tệp task, kế hoạch), chạy tsc và vitest
`src/server/crm` (106/106). **KẾT LUẬN: ĐẠT** — không lỗi phải sửa trước commit. Phát hiện và xử lý:

1. [nên sửa] `safeArticleHtml` vượt được bằng `<img/onerror=…>`, `jav&#x61;script:`, `java\tscript:` → **đã sửa**:
   thuộc tính sau khoảng trắng/gạch/nháy; giải mã tham chiếu ký tự và bỏ ký tự điều khiển trước khi kiểm scheme; 6 ca
   test mới. Vẫn là danh sách chặn: **trước khi hiện bài viết** (sau mockup) phải có bộ lọc theo danh sách cho phép.
2. [nên sửa] Chế độ crm vẫn "khôi phục" intent Nhanh cũ (ghi `resentAt`, báo Telegram, và sẽ gửi payload Nhanh sang CRM
   khi Task 212 cài `createOrder`) → **đã sửa** (`recoverStuck`, `recoverNhanh` bỏ qua ở crm), test đỏ trước rồi xanh.
3. [nên sửa] `COMMERCE_SOURCE=nhanh|fixture` đè `COMMERCE_MODE` chỉ ở storefront → **đã sửa**: chỉ `crm` đè.
4. [nên sửa] Ghi trạng thái (lịch, mốc, cảnh báo) tăng revision → dựng lại danh mục và log "article refused" mỗi 15 s →
   **đã sửa**: `setState` không tăng, `setData` (phân loại, đã bán đổi) và `apply` có sản phẩm đổi mới tăng; test mới.
5. [ghi chú] Chưa có địa giới mà CRM ngừng → mỗi request chờ timeout → **đã sửa**: thử lại tối đa mỗi 30 s; test mới.
6. [ghi chú] Giới hạn tần suất (`http.ts`) chỉ bật ở `nhanh`; ở crm báo giá/phí ship đang trả 503 → **Task 212 phải bật**.
7. [ghi chú] Mốc `since` đầu theo đồng hồ website (lệch > 30 s có thể sót thay đổi tới lần tải lại cả) → ghi "Việc phát
   hiện thêm": xin CRM thêm mốc máy chủ vào trang sản phẩm.
8. [ghi chú] Slug trùng: mẫu mới có uuid nhỏ hơn có thể lấy slug gốc của mẫu cũ → ghi "Việc phát hiện thêm" (Task 215).
9. [ghi chú] Tệp task nói "một nhịp khi có yêu cầu" → đã sửa câu chữ (quyết định 9).
10. [ghi chú] Bài viết trên trang chi tiết chờ mockup → giữ "Cần mockup" (quyết định 1).

Sau sửa: typecheck, lint sạch; `npm test` 85 tệp / 625 test đạt.

Review lại phần sửa (cùng agent): cả 5 bản sửa đạt, không hồi quy (tsc sạch, `src/server/crm` 116/116).
**KẾT LUẬN: ĐẠT**, không mục phải sửa. Ghi chú nhỏ đã làm: `recoverNhanh` kiểm `row.nhanh.failed` trước khi trả sớm ở
chế độ crm (intent Nhanh đã bị từ chối vẫn báo lỗi như cũ). Ghi chú còn lại: hai tiến trình chung thư mục dữ liệu thì
`data_version` đổi mỗi nhịp → dựng lại danh mục thường xuyên (chấp nhận được).
