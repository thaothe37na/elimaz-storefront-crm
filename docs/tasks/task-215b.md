# Task 215b: Chuyển hướng URL danh mục Nhanh cũ sang danh mục CRM

Nhánh `crm/m5`, worktree `apps/storefront-crm`. Việc phát hiện thêm của Task 215 (`docs/tasks/task-215.md`: «URL danh
mục `/san-pham?categoryId=nhanh-cat-<id>` cũ chưa có chuyển hướng»), điều phối M5 đêm 27/11. Kế hoạch
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 215», QĐ20; luật khớp danh mục theo đường tên
của Task 466 (`docs/tasks/task-466.md`, quyết định 2 và ghi chú reviewer cho Task 467).

## Mục tiêu

- `scripts/crm-id-map.ts` thêm phần danh mục vào `crm-id-map.json`: `categories {nhanhCatId: crmCategoryId}` và
  `unmatched.categories [{nhanhId, path, reason}]`. Nguồn: bảng `nhanh_categories` của `nhanh.sqlite` website và cây danh
  mục CRM (`GET /api/v1/web/catalog/taxonomy` với khóa dịch vụ chỉ ở header, hoặc `crm_state.taxonomy` trong `crm.sqlite`
  với `--crm-copy`). Khớp theo **cả đường tên** từ gốc ("Áo > Áo sơ mi"), so tên bỏ hoa/thường và khoảng trắng thừa
  (NFC). Cha không còn hay chính nó → cấp đầu (như `nhanh-projection.ts` và `mapping.ts`). Lý do không khớp:
  `not_found`, `ambiguous` (hai danh mục CRM cùng đường tên — không đoán), `parent_loop`. In dòng `Categories: x/y matched`
  và từng danh mục không khớp. Không gọi Nhanh; vẫn chỉ ghi tệp bảng.
- `scripts/apply-crm-id-map.ts`: `checkMap` kiểm `categories` khi có (một mục sai → từ chối cả tệp); bảng cũ không có
  `categories` vẫn nhận. Không đổi gì khác (yêu thích/đánh giá không tham chiếu danh mục), chạy khô mặc định như cũ.
- `src/server/crm/legacy-redirect.ts` + `src/proxy.ts`: **chỉ ở chế độ CRM**, `/san-pham?categoryId=nhanh-cat-<id>` (đúng
  một tham số `categoryId`) mà danh mục có trong `categories` → **301** tới cùng URL với `categoryId=crm-cat-<uuid>`, mọi
  tham số khác giữ nguyên thứ tự (lọc màu/cỡ/giá/thuộc tính, `sort`, `cursor`, `utm_*`). Không khớp → đi tiếp tới trang như
  hôm nay (trang coi là danh mục đã xóa). Đích `crm-cat-…` không bao giờ bị chuyển lần nữa (không vòng lặp). Dùng chung
  tệp, bộ đệm theo mtime và cảnh báo một lần của Task 215.

## Ảnh hưởng

- Shopper: không giao diện mới (không cần mockup). Chế độ Nhanh/fixture: proxy so chuỗi đường + tham số rồi env, không đọc
  tệp, không chuyển. Chế độ CRM: chỉ URL danh mục Nhanh khớp mới 301; thêm một `statSync` cho request
  `/san-pham?categoryId=nhanh-cat-…` (không cho request khác).
- Sitemap: không đổi. `sitemap.ts` và `/danh-muc` lấy id từ `api.categories()` — ở chế độ CRM là `crm-cat-<uuid>`
  (`mapping.ts`), không trỏ id Nhanh.
- Không tiền/đơn. Dữ liệu: không ghi gì mới (bảng vẫn do chủ shop dựng đêm mở).

## Test

- `scripts/crm-id-map.test.ts` (+5): **khớp đúng** theo đường tên, bỏ hoa/thường và khoảng trắng; **danh mục con** đúng cha
  ("Áo > Áo sơ mi" và "Váy đầm > ÁO SƠ MI" ra hai danh mục CRM khác nhau, "Áo sơ mi" cấp đầu không bị lấy nhầm); **tên trùng**
  (hai CRM "Quần") → `ambiguous`, không đoán; không có trong CRM → `not_found`; vòng cha Nhanh → `parent_loop`; cha Nhanh đã
  xóa → cấp đầu; vòng cha CRM không khớp, cha CRM thiếu → cấp đầu; bảng + dòng in; bảng không có danh mục → phần rỗng; đọc
  `nhanh_categories` thật (store website), taxonomy từ CRM giả (một lần 503 rồi gửi lại, khóa chỉ ở header, khóa sai → chỉ
  mã trạng thái) và từ bản sao `crm.sqlite` (chưa có taxonomy → null).
- `src/server/crm/legacy-redirect.test.ts` (+6): danh mục và danh mục con → đúng `crm-cat-…`, **tham số lọc giữ nguyên thứ
  tự** (`sort`, `color` có dấu, `tt.chat-lieu`, `utm_source`); **không khớp** (`nhanh-cat-99`, mã CRM sai trong tệp,
  `nhanh-cat-0`, `nhanh-cat-7x`, hai `categoryId`, không có, trang khác `/tim-kiem`, `/san-pham/<slug>`) → null; chính URL mới
  không chuyển; bảng cũ không có `categories` vẫn chuyển sản phẩm; **chỉ chế độ CRM** (`nhanh`, `COMMERCE_MODE=nhanh`, không
  đặt → không chuyển); qua `proxy()` thật: 301 + Location giữ query, theo Location → 200 không chuyển nữa, không khớp → 200;
  **nguồn Nhanh qua proxy → 200, không Location**.
- `scripts/apply-crm-id-map.test.ts` (+1 ca trong test có sẵn): `categories` hợp lệ nhận; mục sai (mã không phải uuid, khóa
  không phải số, `null`) → từ chối cả tệp.
- Kiểm đột biến (4): bỏ kiểm chế độ CRM cho danh mục, nhận tên trùng (lấy cái đầu), khớp chỉ theo tên lá, nhận nhiều
  `categoryId` → **4/4 đỏ** (2, 3, 4, 1 test đỏ). Mã đã trả về như cũ.

## Bằng chứng

```
$ npm run typecheck   → tsc --noEmit (không lỗi)
$ npm run lint        → Checked 441 files in 62ms. No fixes applied.
$ npm test            → crm-contract --check: ok; Test Files 98 passed (98); Tests 885 passed (885)
$ npx vitest run scripts/crm-id-map.test.ts scripts/apply-crm-id-map.test.ts scripts/export-admin-data-for-crm.test.ts src/server/crm/legacy-redirect.test.ts
                      → Test Files 4 passed (4); Tests 45 passed (45)
```

Bản sao `apps/storefront/.nhanh-live-data/nhanh.sqlite` (28/10) chép vào scratchpad; CRM dev không chạy nên cây CRM mô
phỏng 1:1 từ chính cây Nhanh (đo chất lượng tên/cha của Nhanh, chưa phải đối chiếu CRM thật):

```
Categories: 9/9 matched, 0 unmatched
shasum -c (bản gốc) → OK
```

Qua Next thật (không Playwright): `COMMERCE_SOURCE=crm CRM_ID_MAP_FILE=<scratchpad> next dev --port 4187` (cổng trống), dừng
bằng PID sau khi xong:

```
$ curl -sI "http://127.0.0.1:4187/san-pham?sort=price-asc&categoryId=nhanh-cat-12&color=%C4%90en&utm_source=zalo"
HTTP/1.1 301 Moved Permanently
location: /san-pham?sort=price-asc&categoryId=crm-cat-00000000-0000-4000-8003-000000000002&color=%C4%90en&utm_source=zalo
$ curl -sI "http://127.0.0.1:4187/san-pham?categoryId=nhanh-cat-99"                → HTTP/1.1 200 OK (không chuyển)
$ curl -sI "http://127.0.0.1:4187/san-pham?categoryId=crm-cat-00000000-…-000000000002" → HTTP/1.1 200 OK (không vòng lặp)
```

## Quyết định thay chủ shop

1. **Khớp theo cả đường tên**, không chỉ tên lá: "Áo sơ mi" dưới "Áo" và dưới "Váy đầm" là hai danh mục. Đúng luật Task 466
   (danh mục đi bằng đường tên) để Task 467 nhập cùng một cách.
2. **Tên so bỏ hoa/thường và khoảng trắng thừa** (NFC, `vi`), không bỏ dấu: "Áo" ≠ "Ao". Hai danh mục CRM cùng đường tên →
   `ambiguous`, không chuyển (giữ hành vi hôm nay) — chặt, dễ nới sau.
3. **301 làm ở `proxy.ts`** như URL sản phẩm (trang `/san-pham` có `loading.tsx`, `redirect()` ở trang thành 200 + meta
   refresh — bài học Task 215). Đúng một `categoryId` mới chuyển; nhiều giá trị (trang hôm nay bỏ qua) → đi tiếp.
4. **Tham số giữ nguyên thứ tự** qua `URLSearchParams.set`; cách mã hóa có thể đổi hình (`%20` ↔ `+`) nhưng cùng nghĩa.
5. **Bảng cũ (Task 215, không có `categories`) vẫn hợp lệ**: sản phẩm vẫn chuyển, danh mục không chuyển. `--crm-copy` khi
   bản sao chưa có taxonomy → in một dòng báo và không khớp danh mục nào (không dừng cả lệnh: phần sản phẩm vẫn dùng được).
6. `nhanh-cat-0` ("không danh mục" của Nhanh) không chuyển — không phải danh mục trong `nhanh_categories`.
7. Đích là danh mục CRM lúc dựng bảng; danh mục CRM bị xóa sau đó → trang coi là danh mục đã xóa như mọi id lạ. Muốn sửa:
   dựng lại bảng.

## Việc phát hiện thêm

- **Task 467** có thể dùng `categories` của bảng (id CRM sẵn) thay cho tìm theo tên lúc nhập; Task 466 hiện vẫn xuất
  `{nhanhId, path}` (không đổi ở đây) — ghi cho Task 467.
- Cây danh mục thật chỉ đối chiếu được khi CRM có taxonomy thật (đêm mở, M7, RUNBOOK bước 3), cùng lần dựng bảng của Task 215.
- `biome lint` không quét `scripts/` (như Task 215/466): script chỉ được tsc kiểm.

## E2E viết sẵn, chưa chạy

Không thêm spec: như Task 215, môi trường e2e với CRM là Task 218 và máy chủ đọc bảng (trình duyệt không giả được); proxy đã
kiểm bằng vitest gọi `proxy()` thật và bằng curl trên `next dev`. Ca cho Task 218/222: `/san-pham?categoryId=nhanh-cat-<id>&color=…`
→ 301 tới `crm-cat-…` giữ lọc; danh mục Nhanh không trong bảng → trang như hôm nay; `COMMERCE_SOURCE=nhanh` → trang cũ 200.

## Reviewer

Agent general-purpose, đọc `git diff --cached` và tệp này; chạy lại 4 tệp test (45/45) và typecheck.

- **Vòng 1: ĐẠT** (không có lỗi chặn). Đã kiểm: luật cha giống `nhanh-projection.ts`/`mapping.ts`, tiền tố `crm-cat-` khớp
  `CRM_CATEGORY_PREFIX`, không thể vòng lặp, nhiều `categoryId` không chuyển, không có open redirect (chỉ đổi query), chế độ
  Nhanh không đọc tệp, tệp hỏng không crash, bảng cũ vẫn nhận (cả `export-admin-data-for-crm.ts`), khóa chỉ ở header, log không
  dữ liệu cá nhân, sitemap/`/danh-muc` dùng `crm-cat-…` ở chế độ CRM. Nhỏ:
  1. `toLowerCase()` id CRM có thể lệch với `mapping.ts` (so khớp đúng từng chữ) → **đã sửa**: giữ nguyên id.
  2. Nhánh `/san-pham/`: Next tự 308 về `/san-pham` trước proxy (hai bước, không sai) — giữ.
  3. 301 trình duyệt nhớ lâu: dựng lại bảng sau đêm mở thì khách đã ghé vẫn theo đích cũ — đã có ở quyết định 7; ghi cho
     RUNBOOK (Task 221): không dựng lại bảng sau khi mở bán trừ khi cần.
  4. Mục taxonomy CRM hỏng (thiếu `name`) làm dừng cả script → **đã sửa**: lọc bỏ mục hỏng (có test).
  5. Cây sâu > 20 cấp báo `parent_loop` (an toàn, chỉ nhãn) — giữ.
  6. Chưa có test "chế độ Nhanh không chạm tệp" (chỉ kiểm kết quả null; mã so env trước khi đọc tệp) — giữ.
- Sau sửa: typecheck, lint sạch; `npm test` 98 tệp / 885 test xanh.
