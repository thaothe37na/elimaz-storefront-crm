# Task 215 (M5-32): Bảng chuyển mã Nhanh → CRM cho dữ liệu website; chuyển hướng URL cũ

Nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md`
mục «Task 215», QĐ20 (Task 450 thu hẹp: `apply-crm-id-map` chỉ còn đổi yêu thích và đánh giá), QĐ35.

## Mục tiêu

- `scripts/crm-id-map.ts`: đọc bản sao Nhanh cuối cùng trong `nhanh.sqlite` **của website** và danh mục CRM
  (`webCatalogProducts`, hoặc bản sao CRM của website với `--crm-copy`) → `crm-id-map.json`
  `{version, generatedAt, products:{nhanhId:crmId}, variants:{nhanhVariantId:crmVariantId}, productSlugs, nhanhSlugs, variantProducts, unmatched}`.
  Mẫu khớp theo **mã sản phẩm** (cùng quy tắc `productCode` website đang hiện, "EA26.150"), mã hàng theo **SKU** (bỏ
  khoảng trắng, không phân biệt hoa thường) và phải nằm trong đúng mẫu đã khớp. Mã trùng giữa bản cũ (nháp, ngừng bán)
  và bản đang bán → lấy bản đang bán; hai bản đang bán → `ambiguous`. `nhanhSlugs` = đúng slug website dùng ở chế độ Nhanh. In mọi dòng không khớp kèm lý do
  (`no_code`, `not_found`, `ambiguous`, `product_unmatched`, `other_product`) và cờ "đang hiện trên web". Không gọi Nhanh.
- `scripts/apply-crm-id-map.ts --dry-run|--apply` (mặc định chạy khô): chỉ đổi `wishlist` và `reviews` trong
  `engagement.sqlite`; `--apply` sao lưu trước (`engagement.sqlite.bak-crm-id-map-<giờ>`, backup trực tuyến SQLite, quyền
  0600 ngay khi tạo) rồi đổi trong một transaction. In số dòng đổi/gộp/xung đột/«SKU thiếu» (sản phẩm khớp, SKU không)/không
  khớp; không in mã khách, tên, nội dung đánh giá. Tệp bảng có một mục sai định dạng → từ chối cả tệp. Tham số lạ → từ chối.
  Chạy lần hai: 0 thay đổi (dòng đã đổi mang `crm-<uuid>`).
- `src/server/crm/legacy-redirect.ts` + `src/proxy.ts`: **chỉ ở chế độ CRM**, đường `/san-pham/<slug>` mà slug **trùng
  đúng** một slug Nhanh cũ trong bảng → **301** tới slug CRM của sản phẩm đó, giữ nguyên query (`?mau=`, `utm_*`). Mọi URL
  khác đi tiếp tới trang như hôm nay (404 khi không có). Chỉ dùng `node:fs` + env (chạy trước mọi trang), bảng đọc lại khi
  tệp đổi.

## Ảnh hưởng

- Shopper: không đổi gì khi `COMMERCE_SOURCE` khác `crm` (proxy so chuỗi env rồi đi tiếp như cũ, không đọc tệp). Ở chế độ
  CRM, chỉ slug Nhanh cũ đúng từng chữ mới chuyển hướng; không giao diện mới (không cần mockup). Trang sản phẩm không sửa.
- Không tiền/đơn. Dữ liệu: chỉ `engagement.sqlite` khi chủ shop chạy `--apply` (đêm mở, M7).
- `vitest.config.ts`: thêm `scripts/*.test.ts` vào bộ test (kế hoạch đặt test script ở đó).

## Test

- `scripts/crm-id-map.test.ts` (7): bản chép `slugify`/`productCode` bằng bản trong `src`; `crmSlug` = slug của
  `mapCrmCatalog`; **3 sản phẩm, 1 sai mã → báo cáo nêu đúng 1** (và SKU của nó `product_unmatched`); mã trùng hai sản
  phẩm CRM → `ambiguous`, SKU nằm ở sản phẩm khác → `other_product` (không đoán); slug trùng → bỏ khỏi `productSlugs`;
  đọc `nhanh.sqlite` thật (store của website) + CRM giả 205 sản phẩm hai trang, một lần 503 rồi gửi lại, khóa chỉ ở header
  Authorization; khóa sai → lỗi chỉ có mã trạng thái.
- `scripts/apply-crm-id-map.test.ts` (3): **chạy khô không đổi tệp** (sha256 như cũ, không có bản sao lưu); **chạy thật
  trên bản sao → tham chiếu đổi đúng, có tệp sao lưu** chứa dữ liệu cũ, bản gốc không bị đụng; gộp yêu thích trùng, giữ
  đánh giá xung đột; **chạy lần hai → 0 thay đổi**; tệp bảng sai → từ chối.
- `src/server/crm/legacy-redirect.test.ts` (7): **URL cũ → 301 đúng** qua `proxy()` thật (Location + query giữ nguyên);
  **URL lạ → đi tiếp tới trang (404)**: slug CRM tận cùng bằng số `…-ea26-150` khi bảng có Nhanh 150, `ao-0150`, mẫu không
  khớp, không có gợi ý slug, mã CRM sai, mã thoát sai, chính trang mới, đường khác `/san-pham`, không có bảng; chỉ chế độ CRM
  (`nhanh`, `COMMERCE_MODE=nhanh`, không đặt → không chuyển, cả qua proxy); `CRM_ID_MAP_FILE`; tệp hỏng → không chuyển,
  cảnh báo một lần, sửa tệp thì đọc lại.
- Thêm ở vòng sửa: `nhanhSlugs` = slug `projectCatalog` (chế độ Nhanh) dựng từ cùng `nhanh.sqlite`; bản đang bán thắng bản
  ngừng bán cùng mã; dòng «SKU thiếu» đếm riêng và không đổi; bảng sai định dạng bị từ chối; bản sao lưu 0600.
- Kiểm đột biến (mã viết trước test nên kiểm ngược): bỏ kiểm chế độ CRM, bỏ chặn vòng lặp, chạy khô vẫn ghi, bỏ sao lưu,
  bỏ `other_product`, nhận mã trùng → 6/6 đỏ; vòng sửa: bỏ kiểm CRM, 301→308, bỏ đếm «SKU thiếu», bỏ ưu tiên bản đang
  bán, đổi công thức `nhanhSlugs` → 5/5 đỏ. Một đột biến sống: bỏ `umask` (vì `chmodSync` sau đó vẫn đưa về 0600; umask chỉ
  để tệp không lộ trong tích tắc trước chmod). Mã đã trả về như cũ.

## Bằng chứng

```
$ npm run typecheck   → tsc --noEmit (không lỗi)
$ npm run lint        → Checked 440 files in 47ms. No fixes applied.
$ npm test            → contract --check OK; Test Files 96 passed (96); Tests 834 passed (834)
$ npx vitest run scripts/crm-id-map.test.ts scripts/apply-crm-id-map.test.ts src/server/crm/legacy-redirect.test.ts
                      → 9 + 4 + 7 passed
```

Kiểm qua Next thật (không phải Playwright): `COMMERCE_SOURCE=crm FIXTURE_DATA_DIR=<bản sao dev> next dev --port 4187`
(cổng trống), dừng bằng PID sau khi xong:

```
$ curl -sI "http://127.0.0.1:4187/san-pham/ao-sm-dai-tay-phoi-co-duc-1?mau=%C4%90en&utm_source=zalo"
HTTP/1.1 301 Moved Permanently
location: /san-pham/ao-sm-dai-tay-phoi-co-duc-ea26-004?mau=%C4%90en&utm_source=zalo
$ curl -sI http://127.0.0.1:4187/san-pham/ao-sm-dai-tay-phoi-co-duc-ea26-001     (slug lạ)
HTTP/1.1 200 OK        (trang "không tìm thấy" dạng stream như hôm nay; không chuyển hướng)
```

Chạy khô trên **bản sao** dữ liệu dev (`apps/storefront/.nhanh-live-data/nhanh.sqlite` bản 28/10 và
`engagement.sqlite`, chép vào scratchpad; bản gốc không đụng). CRM dev (4190) không chạy, nên phía CRM là danh mục mô
phỏng dựng 1:1 từ chính bản sao Nhanh (mã và SKU giữ nguyên, như một lần nhập vào CRM giữ mã) — số liệu đo chất lượng
mã/SKU của Nhanh, chưa phải đối chiếu với CRM thật:

```
$ node scripts/crm-id-map.ts --data-dir <bản sao> --crm-copy
Products: 277/277 matched, 0 unmatched (0 on the website now)
SKUs: 1823/1828 matched, 5 unmatched (5 on the website now)
  sku nhanh 526 (model 525) "" [shown]: no_code
  sku nhanh 527 (model 525) "" [shown]: no_code
  sku nhanh 1516 (model 1515) "" [shown]: no_code      (+1517, 1518)
$ node scripts/apply-crm-id-map.ts --dry-run --data-dir <bản sao>
Wishlist: 0 Nhanh rows; Would change 0, merged 0, unmatched 0
Reviews: 0 Nhanh rows; Would change 0, conflicts 0, unmatched 0
Dry run: nothing changed.                               (sha1 engagement.sqlite trước = sau)
$ node scripts/apply-crm-id-map.ts --apply --data-dir <bản sao>
Backup: <bản sao>/engagement.sqlite.bak-crm-id-map-2026-11-26T17-39-43-033Z   (-rw-------)
... Changed 0 ... Applied.
```

## Quyết định thay chủ shop

1. **301 làm ở `src/proxy.ts`, không ở trang sản phẩm**: trang có `loading.tsx` nên trả dạng stream — `redirect()` ở đó
   thành 200 + meta refresh (reviewer phát hiện). Proxy trả 301 thật (đã curl).
2. **Chỉ chuyển khi slug trùng đúng slug Nhanh cũ** (`nhanhSlugs`), không suy mã Nhanh từ số cuối slug: slug CRM cũng tận
   cùng bằng số (mã "EA26.150" → `…-ea26-150`), suy từ số sẽ chuyển nhầm một trang CRM đã ngừng sang sản phẩm khác. Ở chế
   độ Nhanh website cũng chỉ nhận đúng slug nên không mất URL nào.
   Đích là slug CRM lúc dựng bảng (`productSlugs`); đổi tên sản phẩm trên CRM sau đêm mở thì đích cũ 404 — giống mọi link
   CRM khi đổi tên. Muốn khắc phục: dựng lại bảng.
3. **SKU chỉ khớp khi nằm đúng mẫu CRM đã khớp theo mã sản phẩm**; mẫu sai mã thì SKU của nó cũng báo không khớp
   (`product_unmatched`) thay vì khớp riêng theo SKU. Chặt hơn, dễ nới sau.
4. **Bảng đọc ở `<FIXTURE_DATA_DIR>/crm-id-map.json`** (đổi được bằng `CRM_ID_MAP_FILE`); không có tệp → không chuyển
   hướng (an toàn mặc định). Định dạng tệp mở rộng so với kế hoạch (`productSlugs`, `variantProducts`, `unmatched`, `version`);
   `products`, `variants` giữ đúng hình kế hoạch cho Task 466.
5. **Dòng yêu thích/đánh giá có sản phẩm khớp mà SKU không khớp → giữ nguyên, đếm «SKU thiếu»** (không đoán biến thể theo
   màu/cỡ): điền SKU, dựng lại bảng, chạy lại — an toàn, chạy lại được.
6. **Yêu thích trùng sau khi đổi → gộp (xóa dòng cũ)**; **đánh giá trùng (một khách một sản phẩm) → giữ nguyên dòng cũ, đếm
   xung đột**, không xóa nội dung khách viết.
7. **Sao lưu luôn tạo khi `--apply`** (kể cả khi 0 thay đổi), không ghi đè bản sao lưu đã có.
8. Script tự chứa (node + better-sqlite3) như `import-birthday-codes-to-crm.ts`; `slugify`, `productCode` chép lại, test
   giữ cho bằng bản trong `src`.

## Việc phát hiện thêm

- **5 SKU đang hiện trên web không có mã hàng trong Nhanh** (Nhanh id 526, 527, 1516, 1517, 1518; mẫu 525, 1515): không
  khớp được theo SKU. Cần nhân viên điền SKU (trên Nhanh hoặc CRM) trước đêm mở — **Dừng để hỏi** chủ shop.
- **Bảng thật chỉ dựng được khi CRM có danh mục thật** (đêm mở, M7, sổ tay RUNBOOK bước 3): cần khóa dịch vụ thật và dữ liệu
  CRM — **Dừng để hỏi**; phần còn lại đã xong và chạy khô được.
- `--apply` phải chạy khi website dừng (dòng ghi giữa lúc sao lưu và lúc đổi sẽ không có trong bản sao lưu): cần thêm câu
  này vào sổ tay đêm mở RUNBOOK bước 3 (Task 221).
- "Đã xem gần đây" lưu slug cũ trong `localStorage` của trình duyệt khách: không đổi được từ máy chủ; mở lại thì nhờ
  chuyển hướng ở trên.
- URL danh mục `/san-pham?categoryId=nhanh-cat-<id>` cũ chưa có chuyển hướng (kế hoạch chỉ nêu sản phẩm) — ghi cho Task 218/222.
- Bản sao lưu `engagement.sqlite` dev không có yêu thích/đánh giá nào nên số đổi là 0; số thật chỉ có ở máy chủ.

## E2E viết sẵn, chưa chạy

Không thêm spec: môi trường e2e với CRM (`COMMERCE_SOURCE=crm`, CRM giả, cổng 4185) là Task 218; máy chủ website đọc
bảng, trình duyệt không giả được (proxy đã kiểm bằng vitest gọi `proxy()` và bằng curl trên `next dev`). Ca cho Task 218:
`/san-pham/<slug Nhanh>-<id>` → 301 tới slug CRM (giữ query); slug Nhanh không trong bảng → 404; slug CRM đang bán → 200
không chuyển; `COMMERCE_SOURCE=nhanh` → trang cũ 200. Đường fixture không đổi; lúc đóng mốc chạy lọc theo tệp: `npx playwright test tests/e2e/engagement.spec.ts`
(trang sản phẩm + yêu thích/đánh giá).

## Reviewer

Agent general-purpose, đọc `git diff --cached` và tệp này.

- **Vòng 1: CHƯA ĐẠT.** (1) chặn: suy mã Nhanh từ số cuối slug → trang CRM đã 404 dạng `…-ea26-150` có thể bị 301 sang
  sản phẩm khác; (2) `redirect()` trong trang có `loading.tsx` ra 200 + meta refresh, không phải 308; (3) dòng có sản phẩm
  khớp mà SKU không khớp bị bỏ lặng. Nhỏ: umask bản sao lưu, `checkMap` lỏng, mã trùng với bản ngừng bán, chỉ giữ `?mau=`,
  `warned` không reset, tệp tạm, tham số CLI gõ sai. → Đã sửa hết (khớp đúng `nhanhSlugs`; 301 ở `proxy.ts`, đã curl;
  đếm `skuMissing`; các mục nhỏ).
- **Vòng 2: ĐẠT.** Ba lỗi đã sửa; proxy không đụng chế độ Nhanh/fixture; chi phí một `statSync` mỗi request trang sản phẩm ở
  chế độ CRM; không vòng lặp; khóa dịch vụ chỉ ở header; đầu ra không có dữ liệu cá nhân. Nhỏ, không chặn: (a) slug Nhanh
  trùng đúng một slug CRM đang bán sẽ che trang đó → **đã thêm chốt**: bỏ slug đó khỏi `nhanhSlugs` (có test); (b) 301 không
  kiểm sản phẩm còn bán (đã ghi ở quyết định 2); (c) `checkMap` giới hạn slug 120 ký tự (theo store) có thể từ chối cả tệp nếu
  một slug CRM rất dài — an toàn, giữ; (d) `productMatched` đọc số cuối slug chỉ để chọn ô đếm — vô hại.
