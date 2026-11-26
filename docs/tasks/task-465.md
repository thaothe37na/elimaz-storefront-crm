# Task 465 (M5-53) — Website: góp ý và trạng thái nhận đơn qua CRM; chặn ghi `/api/admin/*` còn lại

Làn WEBSITE, nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch:
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 465», QĐ41. CRM: Task 455 (`webSubmitFeedback`),
Task 456 (`webIntakeStatus`, 503 `web_orders_paused`). Phiên trước dừng 25/11 giữa chừng (`admin/http.ts`, `crm/intake.ts`);
phiên 26–27/11 làm tiếp từ đó.

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`:
- Tạm dừng nhận đơn web là của CRM: website đọc `webIntakeStatus` trước khi bắt đầu đơn, nhớ 5 s; tạm dừng → cùng câu
  «ELIMAZ đang tạm dừng nhận đơn…» (mã `CHECKOUT_PAUSED`, đã có ở `Checkout.tsx`); CRM trả 503 `web_orders_paused` lúc
  đặt → cùng câu (đã có từ Task 212). Đơn đã ở hàng đợi cục bộ dạng `queued` vẫn gửi (CRM nhận queued khi tạm dừng).
- Góp ý `/gop-y` gửi `webSubmitFeedback` với một Idempotency-Key; CRM ngừng/mất câu trả lời → hàng đợi cục bộ gửi lại cùng
  khóa, CRM giữ đúng một dòng. Giới hạn 5/giờ và ô bẫy giữ nguyên.
- Mọi đường ghi admin của mục đã chuyển (`checkout-pause`, `feedback/*`, `support-case`, `carriers/*`, `birthdays/*`, cùng
  `campaigns*`, `banners*`, `looks*` của 463/464) trả `410 moved_to_crm`; đọc giữ để xem.

Đường cũ (Nhanh/fixture, `COMMERCE_SOURCE` khác crm) không đổi. Không đổi giao diện shopper.

## Ảnh hưởng

| Tệp | Thay đổi |
|---|---|
| `src/server/crm/intake.ts` (mới) | `createCrmIntake`: `refresh()` đọc `GET /api/v1/web/intake` nếu câu trả lời cuối (hoặc lỗi cuối) cũ hơn 5 s, các lời gọi song song dùng chung một lần đọc; `paused()` chỉ true khi CRM nói paused trong 5 s gần nhất. CRM không trả lời / thân lạ → không tạm dừng (CRM tự kiểm lại lúc nhận đơn), log chỉ mã lỗi. |
| `src/server/crm/source.ts` | Runtime theo thư mục dữ liệu giữ `intake` (một bộ nhớ 5 s/tiến trình), xuất `crm.intake`. |
| `src/server/commerce/service.ts` | `checkoutCrm`: `await c.intake.refresh()` trước transaction. `assertCheckoutOpen`: crm → `crm.intake.paused()`; nguồn khác y như trước (`readOnly`, `checkoutPause`). |
| `src/server/crm/feedback.ts` (mới) | `sendFeedback(client, key, body)` → `sent` (id uuid) / `refused` (`invalid_input`, `idempotency_key_reused`) / `later` (mọi lỗi khác, kể cả 401/403/404 — không phải lỗi của khách; `crmDown` khi hết giờ, lỗi mạng, 503/429). `crmFeedbackClient()`: client CRM chỉ ở máy chủ, null khi không phải crm. |
| `src/server/feedback/store.ts` | Bảng `crm_outbox` trong `feedback.sqlite` (key, payload, client_hash, created_at, sent_at, crm_id, failed, attempts). `submitToCrm`: cùng kiểm form/ô bẫy, giới hạn 5/giờ đếm cả bảng cũ `feedback` lẫn `crm_outbox` (trong một transaction với lệnh chèn), hàng đợi tối đa 1000 (`UNAVAILABLE` 503), khóa `fb_<uuid>`, gửi ngay đúng dòng đó (khách chờ tối đa một lần gọi CRM); CRM từ chối hẳn → `INVALID_INPUT`. Giới hạn theo hợp đồng CRM: mã đơn ≤ 60 (từ chối trước khi vào hàng), `device` cắt 120. `clientHash` gửi CRM = HMAC-SHA256 với bí mật ngẫu nhiên lưu trong `feedback.sqlite` (`crm_meta`), không phải băm trần IP. `resendToCrm`: ít lần thử rồi cũ nhất trước (50/lượt), dừng khi CRM không trả lời (một dòng lỗi riêng không chặn dòng sau), một lượt một lúc mỗi tệp; quá 7 ngày → bỏ (`gave_up`, log số dòng). `startFeedbackResend(dataDir, client)`: nhịp 60 s (`unref`), hỏi client mỗi nhịp. Gửi xong/bị từ chối → xóa nội dung, tên, liên hệ (payload NULL), chỉ giữ băm + giờ 2 giờ cho giới hạn. |
| `src/app/api/engagement/[...path]/route.ts` | `feedback` POST: crm → `submitToCrm` với `crmFeedbackClient()` (thiếu cấu hình → 503 `UNAVAILABLE`), bật nhịp gửi lại; nguồn khác → `submit` như cũ. |
| `src/instrumentation.ts` | crm → bật nhịp gửi lại góp ý lúc khởi động (góp ý còn chờ từ trước khi khởi động lại không phải đợi khách kế tiếp). |
| `src/server/admin/http.ts` | `MOVED_TO_CRM` + `movedToCrm(route)` (khớp cả mục, `support-cases` không khớp `support-case`); một chốt sau đăng nhập/`me`: crm + không phải GET + mục đã chuyển → 410 trước khi đọc thân. Gộp hai chốt riêng của 463/464 vào đây; `carriers/save` đổi 409 `managed_in_crm` → 410 `moved_to_crm`. |
| `tests/support/fake-crm.ts` | `state.webOrdersPaused` (`webIntakeStatus`; `webCreateOrder` sync → 503 `web_orders_paused`, queued vẫn tạo), `state.feedback` + `webSubmitFeedback` (kiểm như CRM, một dòng mỗi khóa nhờ kho khóa sẵn có). |
| `src/server/crm/shipping.test.ts` | Ca admin carriers: 409 `managed_in_crm` → 410 `moved_to_crm`. |
| `contracts/crm-openapi.yaml`, `contracts.gen.ts` | Commit riêng `aa5ea2d` trước: đồng bộ hợp đồng CRM (mã lỗi, schema M4 chat/live) — `crm-contract --check` đỏ với `main` CRM hiện tại; không đổi hành vi. |

## Test (vitest, CRM giả)

`src/server/crm/feedback-intake.test.ts` — 21 test:
- Tạm dừng ở CRM → `CHECKOUT_PAUSED` 503, không gửi `webCreateOrder`, lần thứ hai trong 5 s không hỏi lại CRM, hàng đợi
  không có gì; mở lại + quá 5 s → hỏi lại, cùng khóa đặt được, một đơn.
- CRM nói «không tạm dừng» rồi tạm dừng lúc đơn tới (503 `web_orders_paused`) → cùng `CHECKOUT_PAUSED`, không đơn.
- Đơn vào hàng đợi khi CRM ngừng (thành `queued`), shop tạm dừng, CRM lên lại → đơn vẫn vào CRM (`queued`), không báo
  nhân viên, ý định `ACCEPTED`. [WB14]
- CRM không trả lời trạng thái → đơn vẫn đi. Cờ tạm dừng cũ trong `admin_settings` không chặn đơn ở crm (nguồn khác:
  `tests/admin.test.ts`, `tests/nhanh-commerce.test.ts`).
- `createCrmIntake`: song song một lần đọc, nhớ 5 s, câu cũ không dùng, lỗi cũng nhớ 5 s, thân lạ → không tạm dừng.
- Góp ý: đúng trường của CRM, khóa `fb_<uuid>`, băm client (không IP), xóa nội dung sau khi gửi; CRM ngừng → 201, gửi lại
  khi lên, đúng một dòng; mất câu trả lời → gửi lại cùng khóa, một dòng; CRM ngừng → một lượt dừng ở dòng đầu, gửi cũ
  trước; 5/giờ (đếm cả dòng cũ), ô bẫy không gửi, form sai không vào hàng; CRM từ chối → `INVALID_INPUT` không gửi lại;
  khóa sai (401) → giữ lại; trả lời không có id uuid → không coi là đã gửi.
- Admin: 10 đường ghi → 410 `moved_to_crm` dù thân sai, cờ tạm dừng không đổi; đọc `feedback`, `support-cases`, `status`,
  `carriers` → 200; `logout` được; không phải crm → không có 410 nào; `movedToCrm` khớp cả mục.

Sau review lần 1 thêm 4 test: UA điện thoại 135 ký tự → cắt 120 và CRM nhận; mã đơn 61 → từ chối trước khi vào hàng
(form cũ vẫn nhận 64); `clientHash` khác SHA-256 trần, cùng khách cùng giá trị; một dòng CRM trả 500 không chặn dòng sau,
quá 7 ngày → `gave_up`; nhịp gửi lại (giờ giả) hỏi client mỗi nhịp, null → bỏ qua, một nhịp mỗi thư mục. CRM giả kiểm mọi
giới hạn của `WebFeedbackRequest` và không nhận trường lạ. Thứ tự gửi lại: ít lần thử trước.

`tests/engagement-route.test.ts` — 3 test mới (route thật, env crm, CRM giả): 201 và một dòng ở CRM; CRM ngừng → 201,
gửi lại khi lên; chữ quá ngắn → 400, không gửi.

Đột biến (tạm sửa rồi trả lại): bỏ `await c.intake.refresh()` → 1 test đỏ; gửi lại với khóa mới → 1 test đỏ.

## Bằng chứng

```
$ npx vitest run src/server/crm/feedback-intake.test.ts tests/engagement-route.test.ts tests/feedback.test.ts
      Tests  34 passed (34)
$ npm run typecheck   → tsc --noEmit (không lỗi)
$ npm run lint        → Checked 438 files in 122ms. No fixes applied.
$ npm test            (sau review lần 1)
 Test Files  93 passed (93)
      Tests  814 passed (814)
```

Lần chạy nhóm (21 tệp song song) có `tests/admin.test.ts › limits one client trying many staff emails` quá giờ 5 s
(5994 ms) do tải máy; chạy riêng và trong `npm test` đều xanh.

## Quyết định thay chủ shop

1. **410 chỉ khi `COMMERCE_SOURCE=crm`** (giống 463/464, theo lời giao việc). Nguồn khác: admin website ghi như cũ.
2. **`carriers/save` đổi từ 409 `managed_in_crm` sang 410 `moved_to_crm`** để mọi mục đã chuyển trả một mã (kế hoạch ghi
   `carriers/save` → 410). `saveCarrierSettings(…, "crm")` vẫn ném 409 nếu ai gọi thẳng — lớp phòng thủ thứ hai, giữ.
3. **`birthdays/run` cũng 410** (kế hoạch: `birthdays/*`). Quà sinh nhật ở crm vẫn chạy theo lịch 15 phút
   (`sendCrmGifts`), chỉ nút «chạy ngay» trong admin website bị chặn. Dễ đảo: bỏ `birthdays/run` khỏi danh sách.
4. **Ở crm, cờ tạm dừng trong admin website bị bỏ qua**: ghi của nó đã 410, nên một cờ «đang dừng» còn sót từ trước khi
   chuyển sẽ chặn đơn mãi mà không ai tắt được. Tạm dừng là của CRM.
5. **CRM không trả lời trạng thái nhận đơn → coi như đang nhận** (hợp đồng: chỉ để hiện; CRM kiểm lại lúc tạo đơn); lỗi
   cũng nhớ 5 s để CRM ngừng chỉ tốn một lần chờ mỗi 5 s.
6. **Khóa góp ý sinh ở máy chủ website lúc nhận form** (`fb_<uuid>`), không ở trình duyệt lúc mở form như mô tả hợp
   đồng: không phải sửa giao diện/JS của `/gop-y` (cần mockup), vẫn bảo đảm «gửi lại cùng khóa, một dòng» cho mọi lần
   website gửi lại. Khách tự bấm gửi hai lần vẫn là hai dòng, như hiện nay. Dễ đảo: nhận `key` từ thân khi form có.
7. **CRM ngừng khi khách gửi góp ý → vẫn báo khách đã gửi (201)**, góp ý chờ trong hàng đợi; hàng đợi đầy 1000 → 503.
   Sau khi CRM có góp ý, website xóa nội dung, tên, liên hệ khỏi `feedback.sqlite`. Chờ quá 7 ngày → bỏ, log số dòng.
9. **`clientHash` gửi CRM là HMAC với bí mật riêng của website** (sinh ngẫu nhiên, nằm trong `feedback.sqlite`), không
   cần biến môi trường mới; giới hạn 5/giờ cục bộ vẫn dùng băm cũ để đếm chung với dòng cũ.
8. **Đồng bộ hợp đồng CRM trong commit riêng** `aa5ea2d` (như 25fc036) để `crm-contract --check` xanh.

## Việc phát hiện thêm

- Màn admin website ở crm vẫn hiện nút «Tạm dừng nhận đơn», «Lưu» góp ý/hãng/sinh nhật; bấm → lỗi chung (410). Cần một
  câu «Mục này đã chuyển sang CRM» trong `AdminConsole` (admin, không phải giao diện shopper) — để task gỡ admin (M5-39).
- `GET status` của admin ở crm vẫn đọc cờ tạm dừng cục bộ, không phải của CRM (chỉ để xem; đơn theo CRM).
- Góp ý cũ trong bảng `feedback` (trước khi chuyển) chưa được chuyển sang CRM — thuộc Task 466/467 (xuất/nhập dữ liệu).

## E2E viết sẵn, chưa chạy

Không thêm spec mới: môi trường e2e với CRM (`COMMERCE_SOURCE=crm`, CRM giả, cổng riêng) là Task 218; máy chủ website gọi
CRM nên trình duyệt không giả được. Lúc đóng mốc chạy (đường fixture, không đổi, lọc theo tệp; hàng "Money and orders"
→ cả bộ chromium + promo + webkit theo CLAUDE.md): `tests/e2e/unhappy.spec.ts` (tạm dừng nhận đơn), `release-0511.spec.ts`
và `audit-0611.spec.ts` (góp ý `/gop-y`). Ca cho Task 218 với CRM: tạm dừng ở CRM → trang thanh toán hiện câu tạm dừng;
đơn trong hàng đợi vẫn vào CRM; góp ý khi CRM ngừng → gửi lại một dòng; admin ghi → 410.

## Reviewer

Agent general-purpose, đọc `git diff --cached` + tệp task, tự chạy vitest/typecheck.

- **Lần 1: CHƯA ĐẠT.** Phải sửa: (1) `device` cắt 200 nhưng CRM tối đa 120 → UA điện thoại/Zalo bị CRM từ chối, khách
  nhận 400, góp ý mất; (2) `orderRef` 64 > 60 của CRM. Nên sửa: (3) nhịp gửi lại chỉ bật khi có khách gửi, không bật
  lúc khởi động; (4) một dòng lỗi riêng chặn mọi dòng sau; (5) `clientHash` là SHA-256 trần của IP, đảo ngược được.
  Nit: timer và lần gửi của khách trùng nhau → CRM vẫn giữ một dòng.
- Đã sửa cả 5 (xem Ảnh hưởng, Test, QĐ 7 và 9).
- **Lần 2: ĐẠT.** Không còn mục phải sửa/nên sửa. Nit còn lại: lỗi 502/504 từ proxy khi CRM ngừng không tính là «CRM
  ngừng», một lượt có thể thử tới 50 dòng (lỗi trả về nhanh nên tốn ít); nit timer/lần gửi trùng nhau giữ như đã ghi.
