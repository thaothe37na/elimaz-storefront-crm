# Task 492 — Website: gửi shippingChoice, mở lại cho khách chọn hãng

Làn WEBSITE của M5, nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` **không có mục «Task 492»** (chỉ có Task 214); làm
theo lời giao của phiên và CRM Task 490 (`apps/crm/docs/tasks/task-490.md`, đã gộp main CRM 6f42973). Vùng tiền
(phí ship).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`:
- Trang đặt hàng đưa ra **mọi** lựa chọn CRM báo (`webShippingQuote`), theo thứ tự CRM (hãng ưu tiên đầu, tích sẵn;
  rồi rẻ nhất; phí dự phòng khi không hãng nào báo được) — bỏ giới hạn «chỉ một lựa chọn» (Task 214, quyết định 0).
- Lựa chọn của khách đi tới CRM dưới dạng `shippingChoice` (`accountId`, `service`, `fee` trước miễn phí ship, `quote` =
  đúng thân đã gửi `webShippingQuote`) ở **báo giá** (`webQuote`) và **tạo đơn** (`webCreateOrder`).
- Hai lỗi 422 mới: `shipping_carrier_unavailable`, `shipping_fee_mismatch` → không tạo đơn, khách chọn lại / báo giá lại.
- Đường cũ (`nhanh`, `fixture`) giữ nguyên.

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `src/server/crm/shipping.ts` | Mới: `shippingChoiceOf(crm, fee, quote)` (phí dự phòng: không `accountId`/`service`), `SHIPPING_CHOICE_REFUSALS` |
| `src/server/crm/orders.ts` | `CrmQuoteBasis.shippingChoice?`; `requestQuote` gửi kèm; `FINAL_REFUSALS` thêm 2 mã (CRM lưu theo khóa như `quote_changed`) |
| `src/server/commerce/service.ts` | `shippingOptionsCrm`: bỏ `.slice(0, 1)`, lưu `crmQuote` (thân báo phí) trên bản ghi `shipping`; `quoteCrm`: dựng `shippingChoice` từ bản ghi, giữ nó qua lần hỏi lại khi mã giảm không áp và khi tính lại miễn phí ship, gửi cả ở báo giá nội bộ (CRM không trả lời → đơn `queued`); CRM từ chối lựa chọn ở báo giá → xóa bản ghi lựa chọn đó, `409 SHIPPING_CHANGED`; `checkoutCrm`: `shippingChoice` vào `WebOrderRequest`; `crmRejected`: 2 mã → `409 REQUOTE_REQUIRED` |
| `src/components/Checkout.tsx` | Báo giá trả `SHIPPING_CHANGED` → tải lại danh sách dịch vụ **một lần** (mỗi địa chỉ, đặt lại khi báo giá thành công) + hiện câu có sẵn «Giá hoặc dịch vụ đã thay đổi. Vui lòng kiểm tra và chọn lại dịch vụ trước khi đặt hàng.» ở ô thông báo có sẵn (như khi đơn bị từ chối vì giá đổi); lần nữa → câu có sẵn «Chưa thể xác nhận phí giao hàng. Vui lòng chọn lại dịch vụ.». Không chữ mới, không khối mới, không CSS. |
| `tests/support/fake-crm.ts` | `fakeCheckShipChoice` như CRM Task 490 (hãng còn hiện, phí/dịch vụ khớp báo phí, phí dự phòng, `shippingFee ≤ fee`, tỉnh/phường = địa chỉ giao; không báo phí được gì (mọi hãng lỗi, không phí dự phòng) → 503 `retry_later`; chỉ hãng được chọn lỗi → 422 `shipping_fee_mismatch`, như `CheckChoice` của CRM); `webQuote` kiểm; `webCreateOrder` kiểm (sync → 422 lưu theo khóa; queued → tạo, `priceReview`); fingerprint gồm lựa chọn |
| `src/server/crm/shipping.test.ts` | 5 test Task 214 đổi theo nhiều lựa chọn; 11 test mới |
| `tests/e2e/shipping-changed.spec.ts` | Mới, viết sẵn, chưa chạy |

Đồng bộ hợp đồng (`scripts/crm-contract.mjs`): **đã có sẵn** ở commit riêng `25fc036` (phiên Task 464 làm trước:
«Sync the CRM web contract: Task 490 shippingChoice (optional) and its two error codes, no behaviour change»).
`node scripts/crm-contract.mjs --check` → `crm-contract --check: ok`; không cần commit thêm.

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, CSS, chữ mới.

### Giao diện: không vẽ mới

Nhiều lựa chọn là cách website **đang** cho chọn hãng khi chạy Nhanh/fixture: danh sách nút radio
`radio2 shipping-option` (`Checkout.tsx`), chọn sẵn hãng `preferred` (chủ shop 11/11), không có thì rẻ nhất. Đường
CRM dùng đúng danh sách đó, không thêm gì. Vì vậy không cần mockup.

## Test (vitest, CRM giả là máy chủ HTTP thật) — `src/server/crm/shipping.test.ts`

- Mọi lựa chọn theo thứ tự CRM: Viettel Post 32.000 (ưu tiên, tích), SPX 25.000, Best 28.000; mã tài khoản không ra
  trình duyệt. Hãng ưu tiên lỗi → SPX, Best, không tích. Hãng ưu tiên 2 dịch vụ → cả hai, chỉ dịch vụ đầu tích. 96 kg
  → 3 lựa chọn. Dòng hỏng bỏ, tối đa một dòng tích.
- Khách chọn SPX (không phải hãng ưu tiên): `webQuote` mang `shippingChoice {accountId SPX, service, fee 25.000, quote:
  đúng thân báo phí}`; báo giá 925.000; đơn sync mang cùng lựa chọn, `shippingFee` 25.000, `grandTotal` 925.000; CRM có
  đúng 1 đơn, không `priceReview`.
- Miễn phí ship: đơn trả 0, lựa chọn mang phí hãng 28.000, tổng 900.000.
- Phí dự phòng: lựa chọn chỉ `{fee: 35.000, quote}`.
- Mã giảm không áp: lần hỏi lại bỏ mã nhưng giữ lựa chọn (fingerprint gồm lựa chọn) → đơn nhận. Mã áp (GIAM50): tổng 875.000.
- Hãng bị ẩn sau khi tải danh sách → báo giá `409 SHIPPING_CHANGED`; lựa chọn cũ bị xóa (`SHIPPING_OPTION_INVALID`);
  không đơn; danh sách mới không còn SPX.
- Phí hãng đổi sau khi tải danh sách → `SHIPPING_CHANGED`; danh sách mới phí 27.000, báo giá 927.000.
- Phí đổi giữa báo giá và đặt → CRM 422 `shipping_fee_mismatch` → `409 REQUOTE_REQUIRED`, 0 đơn; bấm lại cùng khóa →
  cùng lỗi, CRM không bị gửi lần hai.
- Hãng bị ẩn giữa báo giá và đặt → `REQUOTE_REQUIRED`, 0 đơn; chọn hãng khác, đặt lại → đơn Best 28.000.
- Chỉ hãng khách chọn ngừng báo phí (hãng khác vẫn báo) → CRM 422 `shipping_fee_mismatch` → `SHIPPING_CHANGED`, không đơn.
- Chưa kiểm được lúc báo giá (mọi hãng lỗi, không phí dự phòng → CRM 503) → giá theo bản sao, đơn `queued` mang lựa
  chọn, CRM tạo kèm `priceReview` (QĐ15).

Kiểm đột biến (sửa tạm `service.ts`, chạy `shipping.test.ts`, trả lại): 6/6 bị bắt — đơn không mang lựa chọn (8 đỏ),
lần hỏi lại khi mã không áp bỏ lựa chọn (1), đơn queued không mang lựa chọn (1), không xóa lựa chọn bị từ chối (1),
không đổi 2 mã thành `REQUOTE_REQUIRED` (2), trả lại «chỉ một lựa chọn» (14).

Phần trình duyệt (`Checkout.tsx`) không có test vitest (không có test component); phủ bằng e2e viết sẵn bên dưới.

## Bằng chứng

```
$ node scripts/crm-contract.mjs --check   → crm-contract --check: ok
$ npx vitest run src/server/crm/shipping.test.ts src/server/crm/orders.test.ts → Tests 77 passed (77)
$ npm run typecheck   → tsc --noEmit, không lỗi
$ npm run lint        → Checked 435 files in 60ms. No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  92 passed (92)
      Tests  790 passed (790)
```

## Quyết định thay chủ shop

1. **Mở lại nhiều lựa chọn bằng đúng danh sách radio đang có** (không vẽ mới, không mockup): đó là giao diện website
   đang dùng khi chạy Nhanh. Đảo ngược: thêm lại `.slice(0, 1)` ở `shippingOptionsCrm`.
2. **Lỗi lựa chọn ở bước báo giá → mã mới `409 SHIPPING_CHANGED`** (chỉ đường CRM sinh ra), không dùng lại
   `SHIPPING_OPTION_INVALID`, để đường Nhanh ở trình duyệt không đổi hành vi. Trình duyệt tải lại danh sách một lần
   và dùng câu, ô thông báo có sẵn. Không có chữ mới.
3. **Lỗi lựa chọn ở bước đặt hàng → `409 REQUOTE_REQUIRED`** như `quote_changed`: trang đặt hàng đã có sẵn cách xử lý
   (bỏ báo giá, hiện «Giá hoặc dịch vụ đã thay đổi…», tải lại dịch vụ). Đơn không tạo; CRM lưu từ chối theo khóa nên
   bấm lại cùng khóa nhận đúng câu trả lời cũ.
4. **Lựa chọn bị CRM từ chối ở báo giá thì xóa khỏi bản ghi** để không báo giá lại được bằng lựa chọn cũ.
5. **Đơn `queued` (CRM không trả lời lúc báo giá) vẫn mang lựa chọn**: CRM tạo đơn, đánh `priceReview` khi lựa chọn sai
   để nhân viên xem (QĐ15), thay vì gửi đơn không hãng.
6. **Bản ghi lựa chọn cũ không có thân báo phí** (tạo trước bản này, sống ≤ 10 phút) → không gửi `shippingChoice` (CRM
   xử lý như client cũ).
7. **Chặn vòng lặp ở trình duyệt**: `SHIPPING_CHANGED` chỉ tự tải lại một lần cho mỗi địa chỉ (đặt lại khi báo giá thành
   công); lần sau chỉ báo «Chưa thể xác nhận phí giao hàng…».

## Việc phát hiện thêm

- Kế hoạch M5 chưa có mục «Task 492» (bảng phụ thuộc, Ca); nên thêm khi cập nhật kế hoạch.
- Sau khi tải lại danh sách, trang tự chọn sẵn và báo giá lại; báo giá thành công thì ô thông báo được xóa ngay
  (cách có sẵn của `choose()`, giống sau `REQUOTE_REQUIRED` ở bước đặt). Khách có thể không kịp đọc câu «Giá hoặc dịch
  vụ đã thay đổi»; tổng tiền mới vẫn hiện trước khi bấm Đặt hàng. Muốn giữ câu lâu hơn là đổi giao diện → cần mockup.
- Nhãn phí dự phòng (Task 214 quyết định 2) vẫn chờ chủ shop duyệt chữ.

## E2E viết sẵn, chưa chạy

- `tests/e2e/shipping-changed.spec.ts` (bộ chromium mặc định, chế độ fixture, chặn `quotes` bằng `page.route`):
  - `SHIPPING_CHANGED on the quote reloads the services once and says so (390px)` và `(1512px)`
  - `SHIPPING_CHANGED that keeps coming: one reload, then 'pick again', never a loop`
- Vùng tiền: lúc đóng mốc chạy đủ ba bộ (chủ shop 24/11): `npx playwright test`,
  `npx playwright test -c playwright.promo.config.ts`, `npx playwright test -c playwright.webkit.config.ts`.
- Task 218 (môi trường e2e với CRM thật): nhiều hãng hiện, hãng ưu tiên tích sẵn, chọn hãng khác → đơn CRM mang
  `webShipping` đúng hãng; hãng bị ẩn giữa chừng → khách được chọn lại.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, CRM Task 490, hợp đồng, mã CRM thật
`apps/crm/internal/httpapi/web/shipping.go`, `webquote.go`; chạy tsc, lint, vitest `shipping.test.ts` + `orders.test.ts`
76/76). **KẾT LUẬN: ĐẠT**. Không có lỗi tiền ở mã website.

1. [nên sửa] CRM giả trả 503 khi chỉ hãng được chọn lỗi; CRM thật (`CheckChoice`) trả 422 `shipping_fee_mismatch` (chỉ
   503 khi không báo phí được gì) → **đã sửa**: CRM giả làm như CRM thật; test "chưa kiểm được" chuyển sang mọi hãng lỗi,
   không phí dự phòng; thêm test "chỉ hãng được chọn lỗi → `SHIPPING_CHANGED`" (77/77).
2. [nên sửa] Tệp task mô tả sai theo điểm 1 → **đã sửa**.
3–5. [ghi chú] Tiền đúng: lựa chọn giữ qua mọi lần dựng `basis`, đơn gửi đúng lựa chọn đã báo giá, `fee` là phí trước
   miễn phí ship (khách trả ≤ `fee`), gửi `service` thô của CRM, phí dự phòng không `accountId`/`service`, tỉnh/phường
   khớp `shipAddress`. Hai mã là từ chối cuối, chỉ ở sync; trình duyệt không lặp; đường Nhanh không sinh
   `SHIPPING_CHANGED`. Mã tài khoản/khóa hãng không ra trình duyệt, log chỉ mã lỗi, không đụng `CRM_SERVICE_KEY`.
6. [ghi chú] CRM giả không đối chiếu cân/giá trị/COD của thân báo phí (test đã khẳng định thân trùng); chưa có test
   lựa chọn bị từ chối ở lần hỏi lại tính miễn phí ship, và đơn sync mất trả lời rồi gửi lại qua hàng đợi vẫn mang lựa
   chọn — cùng đường mã đã phủ, để Task 218.
