# Task 210 (M5-27): Nhánh website, client CRM, máy chủ CRM giả

Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 210», Phần F. Làn L5 (WEBSITE).
Nhánh `crm/m5` (worktree `apps/storefront-crm`, tạo từ `origin/main` 90627d0). Phụ thuộc 189 (khóa dịch vụ) và
190 (danh mục web) đã gộp main CRM; hợp đồng lấy từ `apps/crm` main `104bd03`.

## Mục tiêu

Website có một client máy chủ gọi CRM (`/api/v1/web/*`) có kiểu sinh từ hợp đồng CRM, timeout 4000 ms, lỗi chia ba
loại (`final` / `retry` / `unreachable`), không bao giờ tự sinh khóa chống trùng, không để lộ khóa dịch vụ; một máy chủ
CRM giả cho test; biến môi trường `CRM_API_URL`, `CRM_SERVICE_KEY`, `COMMERCE_SOURCE`, `FLASH_SALE_ENABLED`.
Không đổi giao diện, không đổi hành vi đang chạy (chưa nơi nào gọi client; `COMMERCE_SOURCE` trống giữ nguyên đường cũ).

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `scripts/crm-contract.mjs` (mới) | Chép phần `/api/v1/web/*` + mọi component chúng chạm tới (bắc cầu) từ `../crm/openapi/openapi.yaml`, chép nguyên từng dòng (giữ chú thích); sinh `contracts.gen.ts`; `--check` |
| `contracts/crm-openapi.yaml` (sinh) | 31 path web, 2.823 dòng |
| `src/server/crm/contracts.gen.ts` (sinh) | openapi-typescript 7.13.0; dòng đầu có dấu `source=<sha256 yaml> body=<sha256 thân>` |
| `tools/crm-contract/{package.json,package-lock.json}` (mới) | Bộ sinh ghim phiên bản: `openapi-typescript` 7.13.0 + `typescript` 5.9.3 |
| `src/server/crm/errors.ts`, `client.ts` (mới) | Kiểu `CrmResult`, phân loại, `createCrmClient` |
| `tests/support/fake-crm.ts` (mới) | Máy chủ CRM giả |
| `src/server/crm/client.test.ts`, `contract.test.ts` (mới) | 41 test |
| `src/server/site/config.ts` | Thêm `crmSettings()` (tách khỏi `siteConfig()`) |
| `.env.example` | Bốn biến mới, chú thích tiếng Việt |
| `package.json` | `test` = `node scripts/crm-contract.mjs --check && vitest run`; script `crm:contract` |
| `vitest.config.ts` | Thêm `src/**/*.test.ts` (kế hoạch đặt test cạnh mã ở `src/server/crm/`) |
| `biome.json` | Bỏ qua `src/server/crm/contracts.gen.ts` (`biome format` từng sửa tệp sinh, `--check` bắt được) |

Hành vi client (theo Interfaces của kế hoạch):
- 2xx → `ok` (`replayed` từ `Idempotent-Replayed: true`, `etag`); 304 → `ok`, `notModified: true`, `data: undefined`.
- 503, 429, 409 `request_in_progress` → `retry` với `retryAfterMs` từ `Retry-After` (giây hoặc ngày HTTP), mặc định 1000.
- 4xx khác (kể cả 409 `out_of_stock`) → `final` có `error` (mã CRM, hoặc `http_<status>`) và `body`.
- 5xx khác, quá hạn, lỗi mạng, chuyển hướng, thân 2xx không đọc được → `unreachable` (`timeout` | `network:<mã>` | `http_<status>` | `bad_response`).
- Chỉ nhận path khớp `^/api/v1/web/[A-Za-z0-9._~%/-]+$`, không `..`, không `%2e` (bộ phân tích URL coi là dấu chấm), và
  sau khi dựng URL kiểm lại cùng origin và pathname bắt đầu bằng `<base>/api/v1/web/`; path hay khóa sai → promise bị từ
  chối (không ném đồng bộ); không theo chuyển hướng (`redirect: "error"`);
  khóa chỉ nằm trong closure, gửi ở `Authorization: Bearer`; `Idempotency-Key` chỉ khi người gọi truyền (kiểm mẫu
  `^[A-Za-z0-9_-]{1,128}$` của hợp đồng); `X-Attempt` khi truyền `attempt` (QĐ21).

Máy chủ CRM giả: định tuyến mọi operation trong `contracts/crm-openapi.yaml` theo `operationId`; kiểm Bearer; kho
khóa chống trùng như ADR-41 (gửi lại cùng khóa → câu trả lời đã lưu + `Idempotent-Replayed: true`; cùng khóa khác thân →
422 `idempotency_key_reused`; operation khai `IdempotencyKey` mà thiếu header → 400 `idempotency_key_required`; không
lưu 5xx/429/`request_in_progress`); có sẵn `webCatalogProducts` (trang, `ids`, ETag/304), `webCatalogChanges`, `webCreateOrder`
(một đơn cho mỗi `externalRef`); operation khác trả 501 tới khi test đăng ký `handle()`. Kịch bản theo từng operation
(`script()`): `ok`, `error` (N lần với `times()`), `hang`, `stall-body` (gửi header 200 rồi treo thân), `lose-answer` (ghi xong rồi
cắt kết nối), `drop`, `quote_changed` (đơn `queued` thì tạo với `priceReview: true` như QĐ15), `out_of_stock`, `reply`; `down()`/`up()` cho CRM ngừng hẳn.

## Test

`src/server/crm/client.test.ts` (41) và `contract.test.ts` (7), chạy với CRM giả thật (HTTP trên 127.0.0.1):
- 503 `Retry-After: 2` → `retry` 2000; 503 không `Retry-After` → 1000; 409 `request_in_progress` → `retry`;
  409 `out_of_stock` → `final` kèm `variantId`; 422 `quote_changed` → `final`; 429 → `retry`; 500, trang lỗi HTML 502,
  200 hỏng → `unreachable`; 403 rỗng → `final http_403`; khóa sai → 401 `final`.
- Treo 5 s với `timeoutMs` mặc định 4000 → `unreachable timeout` đúng ở 4000 ms (đồng hồ giả); CRM giả treo thật bị cắt;
  CRM ngừng → `network:…`, trở lại thì đạt; cổng không có ai nghe → `network:…`.
- Cùng `Idempotency-Key` qua ba lần thử (503, 503, 201), `X-Attempt` 1/2/3; mất câu trả lời sau khi CRM ghi → gửi lại
  cùng khóa → `replayed: true`, đúng một đơn; không truyền khóa → không có header; khóa sai mẫu bị từ chối trước khi gửi.
- Path không phải web (`/api/v1/orders`, `..`, `%2e%2e`, `.%2E`, `//host`, URL tuyệt đối, có `?`) bị từ chối, không gửi,
  kể cả dưới base path; không theo 302 (302 trỏ về chính CRM giả, nên theo là đạt 200 → test đỏ).
- Header tới rồi thân treo → `timeout` (timeout bao cả lúc đọc thân). Không truyền khóa → CRM giả trả 400
  `idempotency_key_required`, không tạo đơn; cùng khóa khác thân → 422 `idempotency_key_reused`; `quote_changed`: `sync` bị
  từ chối, `queued` được tạo với `priceReview`.
- Quét mọi kết quả, thông điệp lỗi và mọi dòng `console.*` của cả tệp: không chứa khóa dịch vụ (cả phần bí mật).
- `crmSettings`: trống → đường cũ theo `COMMERCE_MODE`; `crm` hợp lệ; thiếu/sai → `problems` chỉ nêu tên biến;
  live đòi https; `FLASH_SALE_ENABLED` mặc định tắt, chỉ có tác dụng với `crm`; `siteConfig()` không mang giá trị CRM.
- `crm:contract --check` xanh trên tệp đã commit; đỏ khi `contracts.gen.ts` bị sửa tay, khi bản chép yaml đổi mà không
  sinh lại, khi hợp đồng CRM đổi (chỉ khi có `../crm`); trích xuất giữ chú thích, bỏ path nhân viên và component không dùng,
  báo thiếu component.
- Kiểm bằng đột biến (sửa tạm rồi trả lại): cho theo chuyển hướng → 1 test đỏ; 409 nào cũng `retry` → 2 đỏ; ghi khóa vào
  `cause` → đỏ (quét khóa ở `afterAll`); bỏ hủy khi quá hạn → 2 đỏ; bỏ cả hai chốt `%2e` → 4 đỏ. `biome format` lỡ
  định dạng `contracts.gen.ts` → `--check` đỏ 3 test (đã sinh lại, md5 về đúng `e13604b2…`).

## Bằng chứng

```
$ npx vitest run src/server/crm        (sau khi sửa theo review)
 Test Files  2 passed (2)
      Tests  48 passed (48)
$ npm run typecheck        → tsc --noEmit, không lỗi
$ npm run lint             → Checked 409 files … No fixes applied.
$ npm test                 → crm-contract --check: ok
                             Test Files  82 passed (82)   Tests  557 passed (557)  (sau sửa review)
$ CRM_OPENAPI_FILE=/nonexistent node scripts/crm-contract.mjs --check   (như CI, không có ../crm)
crm-contract --check: ok
$ node scripts/crm-contract.mjs (chạy lại) → md5 contracts.gen.ts e13604b2…, crm-openapi.yaml 380d6646… không đổi
```

## Quyết định thay chủ shop

1. **openapi-typescript không vào `devDependencies` gốc** mà ghim ở `tools/crm-contract/` (package.json + lock riêng,
   `openapi-typescript` 7.13.0, `typescript` 5.9.3). Lý do: openapi-typescript cần API JS của TypeScript 5 (peer
   `typescript ^5.x`); website dùng TypeScript 7.0.2 không có API JS, `npm install` báo ERESOLVE, ép vào gốc thì vừa phá
   cây phụ thuộc vừa không chạy. `npm run crm:contract` tự `npm ci --prefix tools/crm-contract` lần đầu. Đảo lại: khi
   openapi-typescript hỗ trợ TS 7, chuyển hai dòng vào `devDependencies` gốc.
2. **`--check` không cần bộ sinh, không cần mạng** (lệch kế hoạch: kế hoạch ghi `devDependencies` gốc, xem 1): so dấu sha256 ghi ở đầu `contracts.gen.ts` (thân + yaml nguồn), nên
   chạy được trong `npm test` trên CI (CI chỉ có repo website, không có `../crm`). Khi có `../crm` (máy dev), `--check`
   còn so bản chép với hợp đồng CRM hiện tại: CRM đổi phần web thì `npm test` của website đỏ tới khi chạy `crm:contract`. Lưu ý: `apps/crm` là repo riêng, `--check`
   so với nhánh đang checkout ở đó; đang ở nhánh tính năng CRM thì có thể đỏ vì lý do không thuộc website
   (`CRM_OPENAPI_FILE=/nonexistent npm test` để bỏ phần so này).
3. **`COMMERCE_SOURCE` trống hoặc sai giá trị → giữ đường cũ theo `COMMERCE_MODE`** (mặc định `fixture` như hiện nay),
   thay vì mặc định `nhanh` như câu chữ kế hoạch: production đang `COMMERCE_MODE=nhanh` nên kết quả giống nhau, còn máy
   dev/test không bị đổi sang Nhanh. Sai giá trị chỉ ghi vào `problems`, không bật `crm`.
4. **`FLASH_SALE_ENABLED` chỉ có tác dụng khi `COMMERCE_SOURCE=crm`** (flash sale của M5 đến từ CRM); nhận `1`/`true`
   như các cờ khác của website.
5. **Cấu hình CRM là hàm riêng `crmSettings()`** trong `config.ts`, không nằm trong `siteConfig()`, vì kiểu `SiteConfig`
   được `Footer.tsx` (component phía trình duyệt) dùng và kết quả `siteConfig()` được truyền làm prop xuống trình duyệt.
6. **Kiểm dạng khóa** đúng mẫu `identity.SplitServiceKey` của CRM (`ek_` + 12 + `_` + 52 ký tự a-z2-7); sai dạng thì
   không dựng cấu hình CRM. URL có user:pass, query hay fragment bị từ chối; live đòi https.
7. **Test đặt cạnh mã** (`src/server/crm/*.test.ts`) như kế hoạch; thêm `src/**/*.test.ts` vào `vitest.config.ts`
   (trước chỉ `tests/*.test.ts`; hiện không có tệp `*.test.ts` nào khác dưới `src`). Thêm `contract.test.ts` ngoài danh
   sách của kế hoạch để tách phần hợp đồng.
8. Tệp task ở `docs/tasks/task-210.md` của worktree website (theo lệnh phiên), không ở `apps/crm/docs/tasks/`.
9. Kiểu kết quả: nhánh 304 tách riêng (`data: undefined`, `notModified: true`) thay vì `data: T` để người gọi không đọc
   nhầm dữ liệu rỗng; các trường khác đúng như Interfaces.

## Việc phát hiện thêm

- 503 `web_orders_paused` (Task 456) không có `Retry-After`; client xếp vào `retry` 1 s như kế hoạch, nhưng Task 212
  cần nhìn `error` để không gửi lại dồn dập mỗi giây khi shop tạm dừng nhận đơn (ghi cho 212).
- 429 `coupon_attempts_exceeded`, `too_fast` là `retry` theo kế hoạch; với khách đang trên trang, Task 212/213 nên hiện
  thông báo thay vì tự gửi lại.
- `vitest.config.ts` dạng ESM trong gói CommonJS sinh cảnh báo của Vite (có sẵn từ trước, không do task này).

- `crmSettings()` trả khóa từ `config.ts`, tệp mà `Footer.tsx` (trình duyệt) nhập kiểu; hiện chỉ `import type` nên không
  lộ. Website chưa có gói `server-only`; khi Task 211 dựng client từ cấu hình, nên chuyển `crmSettings()` sang
  `src/server/crm/settings.ts` (kế hoạch ghi `config.ts` nên task này giữ ở đó).

## E2E viết sẵn, chưa chạy

Không có: kế hoạch không đòi e2e cho task này (client chưa được trang nào dùng; e2e đầy đủ ở M5-35, Task 218).

## Reviewer

Agent general-purpose (đọc `git diff --cached`, tệp task, mục kế hoạch, hợp đồng CRM; chạy vitest, typecheck, lint).

- Lần 1: **CHƯA ĐẠT**. [security] path `/api/v1/web/%2e%2e/orders` qua được kiểm chuỗi, bộ phân tích URL đổi thành
  `/api/v1/orders` → khóa đi tới route nhân viên. [correctness] CRM giả không đòi `Idempotency-Key`, không từ chối cùng
  khóa khác thân; chưa có test timeout lúc đọc thân. Ghi chú: 503 `web_orders_paused`/429 cần giới hạn số lần gửi lại;
  `get`/`post` ném đồng bộ; nên tách `crmSettings` khỏi tệp mà Footer nhập kiểu; `--check` phụ thuộc nhánh của `../crm`.
- Đã sửa: chặn `%2e` + kiểm lại origin/pathname sau khi dựng URL; `get`/`post` async; CRM giả 400
  `idempotency_key_required`, 422 `idempotency_key_reused`, `quote_changed` theo QĐ15; kịch bản `stall-body` + test;
  chú thích `CrmRetry`; `biome.json` bỏ qua tệp sinh. Ghi chú còn lại chép ở «Việc phát hiện thêm», «Quyết định».
- Lần 2: **KẾT LUẬN: ĐẠT** (48/48 vitest phần CRM, `--check` ok, typecheck, lint sạch). Nit không chặn: `contractRoutes`
  chỉ nhận `IdempotencyKey` khai sau `operationId` (đúng với mọi operation web hiện có); CRM giả so thân sau
  `JSON.stringify` nên đổi thứ tự trường cũng bị coi là thân khác (website luôn tuần tự hóa như nhau).
