# Task 212 (M5-29): Đặt hàng qua CRM

Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 212», Phần F. Làn L5 (WEBSITE),
sau 211 (`86d8d88`). Nhánh `crm/m5`, worktree `apps/storefront-crm`. Hợp đồng: `contracts/crm-openapi.yaml`
(`webQuote` Task 192, `webCreateOrder` Task 194, `webOrderChanges`/`webGetOrder`/`webCancelOrder` Task 196, tạm dừng
nhận đơn Task 456, giới hạn đoán mã Task 482). Vùng tiền và đơn.

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`: báo giá theo số của CRM (`webQuote`), đặt hàng bằng `webCreateOrder` với
`Idempotency-Key = appOrderId = externalRef`, hàng đợi cục bộ khi CRM không trả lời (gửi lại cùng mã đơn, `queued`),
bản chiếu trạng thái từ `webOrderChanges`, trang đơn đọc `webGetOrder`, hủy qua `webCancelOrder`, `deliveredPhones`
đọc bản chiếu CRM. Không gọi Nhanh trên đường này; chế độ khác giữ nguyên. Không đổi giao diện shopper.

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `src/server/crm/orders.ts` (mới) | `requestQuote` (webQuote; 429 `coupon_attempts_exceeded` riêng; không trả lời → `unanswered`); `mapCrmQuote` (số CRM → dòng website, kiểm từng đồng: số nguyên, giảm chiến dịch chia hết theo đơn vị, `net` từng dòng, tổng hàng, tổng giảm, phí đúng như đã gửi, `grandTotal`); `couponErrorOf`; `classifyCreate` (created / refused — chỉ từ chối nghiệp vụ `FINAL_REFUSALS` / not_taken / later — mọi 4xx khác như 401, 404, `idempotency_key_reused`); `orderKey`; `createOrder`; `nextDelay` (30 s nhân đôi tới 10 phút, không ngắn hơn Retry-After, Retry-After cũng bị chặn 10 phút); `publicStatusOf`; `syncOrderChanges` (keyset, `hasMore`, xong thì lùi 30 s sau thay đổi cuối, trang rỗng giữ mốc; ngày chuẩn hóa UTC); `orderView` (nhớ 30 s, 404 cũng nhớ, không trả lời thì không nhớ); `cancelOrder` |
| `src/server/commerce/service.ts` | Chế độ crm: `quoteCrm`, `saveCrmQuote` (bản ghi báo giá có `crm: {basis, fingerprint, grandTotal}` — không ra trình duyệt), `checkoutCrm`, `sendCrm`, `acceptCrm`, `crmRound` (hàng đợi + nguồn trạng thái, tối đa 30 s/lượt mỗi thư mục, hẹn giờ 30 s unref), `projectCrm`, `cancelOrder`; `recoverStuck`/`quote`/`checkout`/`intent`/`order`/`authorizedOrder` rẽ nhánh crm trước nhánh Nhanh; repo thêm `remove`, `crmDue`, `crmPending`; `priced(lines, checkStock)`; nguồn CRM bỏ `readOnly` (hết `CHECKOUT_PAUSED` cố định); `Config.crmShipping` (chỉ test tới Task 214), `Config.notify`; `stopCrmOrderTimers` (test) |
| `src/server/crm/store.ts` | Bảng `crm_orders` (externalRef, trạng thái, ngày giao, `changed_at`; không dữ liệu cá nhân), `putOrders` (dòng cũ hơn không đè dòng mới), `orderProjection`; không đổi revision danh mục |
| `src/server/crm/source.ts` | Trả thêm `crm: {client, store, locationCode, variantUuid}` cho đường đơn |
| `src/server/birthday/delivered.ts` | Đơn `source: "crm"`: tính là đã giao khi `crm_orders` có `delivered_at` và trạng thái không phải `returned`/`cancelled` |
| `src/server/commerce/http.ts` | Giới hạn tần suất báo giá/phí ship bật cả ở `crm`; truyền `clientIp` (chỉ `cf-connecting-ip`) vào `quote`/`checkout` |
| `src/server/security/client-ip.ts` | `trustedClientIp` (chỉ `cf-connecting-ip`, không lấy `x-forwarded-for`) |
| `src/features/checkout/contracts.ts` | `source` thêm `"crm"` (kết quả đặt hàng, đơn) — dữ liệu, không đổi hiển thị |
| `tests/support/fake-crm.ts` | `fakeQuote` (giá, chiến dịch làm tròn kiểu website, mã chia dòng, fingerprint); `webQuote`; `webCreateOrder` khi `priceOrders` từ chối như CRM (`item_unavailable`, `out_of_stock`, `coupon_invalid`, `quote_changed`; queued → `priceReview`); `webOrderChanges`, `webGetOrder`, `webCancelOrder` |
| `src/server/crm/orders.test.ts` (mới), `tests/fixtures/web-campaign-rounding.json` (mới) | 43 test |
| `src/server/crm/commerce-crm.test.ts` | Test "checkout tạm dừng" đổi thành "mở, quote lạ → 404, không gửi gì" |

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, component/CSS, `support/service.ts` (Task 213),
`shipping/*` (Task 214).

Luồng đặt hàng ở chế độ crm:
1. Phí ship (`shippingOptions`) như cũ (nguồn CRM còn `CRM_NOT_READY` tới Task 214).
2. Báo giá: `webQuote` với giá bản sao làm `quotedUnitPrice`, phí đoán theo giá bản sao; mã CRM không áp → báo lý do,
   hỏi lại không mã (đơn sẽ gửi không mã, fingerprint khớp); miễn phí ship xét lại theo tiền CRM sau giảm, phí đổi →
   hỏi lại. Tối đa 3 lần hỏi. Dòng `unavailable`/`out_of_stock` → `VARIANT_UNAVAILABLE`/`INSUFFICIENT_AVAILABLE` 409.
   Báo giá không cộng đúng → 503, không hiện, không đặt. CRM không trả lời → báo giá bằng bản sao (không mã: mã hiện
   "Chưa kiểm tra được mã"), đơn sẽ gửi `queued`.
3. Đặt: một transaction kiểm báo giá (phiên bản, hạn, phí ship, tổng = tổng CRM đã báo), lưu đơn ẩn + intent với
   **nguyên văn** `WebOrderRequest`, rồi gửi ngoài transaction: 201 → ACCEPTED; `quote_changed`/`coupon_invalid` →
   `REQUOTE_REQUIRED` (luồng "giá đã đổi" có sẵn) [WB10]; `out_of_stock` → `INSUFFICIENT_AVAILABLE`;
   `item_unavailable` → `VARIANT_UNAVAILABLE`; 4xx khác → `ORDER_NOT_CREATED`; `web_orders_paused` →
   `CHECKOUT_PAUSED`, `too_fast`/`coupon_attempts_exceeded` → `RATE_LIMITED` (không lưu gì cả hai phía, cùng khóa thử
   lại được); 503 Retry-After ≤ 2 s → thử lại một lần ngay, cùng khóa; còn lại → PROCESSING, vào hàng đợi [WB14].
4. Hàng đợi: lượt ≥ 30 s/thư mục (hẹn giờ + mỗi request), tối đa 20 đơn/lượt, giữ chỗ 120 s trước khi gửi (hai lượt hay
   hai tiến trình không gửi cùng đơn). Lần gửi lại đầu: **cùng khóa, cùng thân** (`sync`) → nhận đúng câu trả lời CRM đã
   lưu (đơn, hay từ chối); vẫn không trả lời (trừ 409 `request_in_progress`: lần gốc còn chạy, chờ tiếp cùng khóa) → từ
   đó gửi `queued` dưới khóa `-q`. Từ chối dứt khoát → `failed` + một tin
   Telegram (mã đơn web, không SĐT); shop đã tạm dừng nhận đơn trước lần gửi lại → `failed` + một tin (không lách bằng
   `queued`); quá 10 phút → một tin; quá 1 ngày → dừng, `failed: expired` + một tin. Mọi lần ghi intent đọc lại bản đang
   lưu trong cùng transaction (không ghi đè bằng bản cũ); nhận đơn chỉ một lần (không báo "đơn mới" hai lần).
5. Nguồn trạng thái mỗi lượt: `webOrderChanges` → `crm_orders`; trang đơn: `webGetOrder` (hãng, mã vận đơn, ngày giao)
   → không trả lời thì bản chiếu → không có thì bản của website.

## Test

Chạy được (vitest, CRM giả là máy chủ HTTP thật), `src/server/crm/orders.test.ts` (38):

- Báo giá [WB01] [WB13]: giá bản sao chỉ là `quotedUnitPrice`, báo giá hiện giá CRM (CRM 480.000, bản sao 450.000);
  `fingerprint` không ra trình duyệt; giá do trình duyệt gửi (`unitPrice` ở dòng, `payableTotal` ở checkout) →
  `INVALID_INPUT`, không gửi gì; chiến dịch CRM (giá sau giảm, giá niêm yết giữ); mã CRM áp (chia dòng 25.000/25.000,
  gửi `customerPhone`, `clientIp`); mã CRM từ chối (`EXPIRED`, hỏi lại không mã, đơn không mã); miễn phí ship theo tiền
  CRM (phí 0 → 30.000, hai lần hỏi); 429 `coupon_attempts_exceeded` → `RATE_LIMITED`; dòng hết/ngừng → 409; báo giá
  lệch 1 đồng → 503; hóa đơn ở chế độ crm → `INVOICE_NOT_READY`.
- Đặt hàng: đơn thẳng (khóa = externalRef, `sync`, người mua/địa chỉ/mã tỉnh-xã, phí, `grandTotal`; không mã thì không
  gửi IP; trang đơn đúng `orderSchema`); người nhận khác → `shipAddress` là người nhận; bấm đúp cùng khóa và cùng báo
  giá khóa khác → CRM nhận **một** đơn [WB07]; CRM ghi xong rồi mất câu trả lời → trang kết quả không gửi gì, hàng đợi
  sau 30 s gửi lại cùng khóa, cùng thân → CRM trả lại đơn đã lưu, một đơn [WB07]; CRM từ chối rồi mất câu trả lời →
  lần gửi lại nhận lại từ chối, không đơn giá khác, một tin; mất câu trả lời rồi lần gửi lại cũng không trả lời →
  `queued` dưới khóa `-q` vẫn tìm đúng một đơn; shop tạm dừng trước lần gửi lại → không đơn, không `queued`, một tin;
  lỗi không nói gì về đơn (401) → vẫn chờ, không báo "không có đơn", sửa khóa → một đơn; CRM ngừng 3 lượt (30/60/120 s) rồi trở lại →
  đúng một đơn `queued`, không báo động [WB14]; giá đổi giữa báo giá và đặt → `REQUOTE_REQUIRED`, không đơn, cùng khóa
  không gửi lại, báo giá mới → đơn mới với externalRef mới [WB10]; `out_of_stock` ở hàng đợi → `failed`, **đúng một**
  tin, không SĐT, không gửi lại; bận 1 s → thử lại một lần cùng khóa, cùng thân; `web_orders_paused` →
  `CHECKOUT_PAUSED`, không vào hàng đợi, mở lại cùng khóa → một đơn; `too_fast` → `RATE_LIMITED`; đơn có mã giữ IP
  Cloudflare qua lần gửi lại; CRM ngừng lúc báo giá → báo giá bản sao, đơn `queued`, CRM đánh `priceReview`; 10 phút →
  một tin, 1 ngày → dừng + một tin, `ORDER_NOT_CREATED`; tổng báo giá đã lưu bị sửa → `REQUOTE_REQUIRED`; hai lượt hàng
  đợi chồng nhau không gửi một đơn hai lần; báo giá không có phần CRM (trước khi chuyển) → `REQUOTE_REQUIRED`; quote lạ
  → 404.
- Trạng thái, trang đơn, hủy: nguồn trạng thái đổi trạng thái trang đơn và đơn của form hỗ trợ (`InTransit` →
  `Delivered`, ngày `+07:00` → UTC); phân trang keyset 100/100/50, mốc lùi 30 s, trang rỗng giữ mốc, CRM ngừng → `null`; `webGetOrder`
  (hãng, mã vận đơn) nhớ 30 s, CRM ngừng → bản chiếu; hủy ngay / yêu cầu hủy `YC-0001` / `cannot_cancel` → 409 /
  CRM ngừng → 503 / trình duyệt khác → 404, khóa hủy là sha256; `deliveredPhones` đếm đơn CRM khi bản chiếu có ngày
  giao, không đếm khi `returned`, dòng cũ không đè dòng mới.
- Mảnh lẻ: lịch gửi lại; phân loại mọi câu trả lời tạo đơn (409 `out_of_stock` dứt khoát, 409 `request_in_progress` thử
  lại, 401/404/`idempotency_key_reused` là "để sau"); nhãn CRM → trạng thái công khai; lý do mã; `mapCrmQuote` 8 kiểu lệch.
- Bảng làm tròn: `tests/fixtures/web-campaign-rounding.json` = bảng sinh từ `campaignPrice` của engine (200 dòng); khi có
  `../crm` thì bằng đúng `apps/crm/testdata/contracts/web-campaign-rounding.json`.
- Đường cũ (`nhanh`, `fixture`): toàn bộ test cũ đạt nguyên.

Kiểm đột biến (sửa tạm, chạy `orders.test.ts` + `tests/birthday.test.ts`, trả lại): 23/25 bị bắt. Hai còn sống, vô
hại trong một tiến trình (chỉ chặn đua giữa hai tiến trình chung thư mục dữ liệu, truy vấn đã lọc sẵn): kiểm lại
`alertedAt` trong transaction ghi; "đã ACCEPTED thì không nhận/báo lại" (tin "đơn mới" đi qua `notifyStaff`, test
không đếm được). Bị bắt: chỉ từ chối nghiệp vụ là dứt khoát; tạm dừng trước lần gửi lại; chỉ hàng đợi mới chuyển
`queued`; trang rỗng giữ mốc; khóa `-q` bỏ; bỏ kiểm
`grandTotal`, chia hết theo đơn vị; `not_taken` coi như thử lại; Retry-After không chặn; không xóa intent khi tạm dừng;
không chuyển `queued`; không hỏi lại khi mã không áp; không ghi `alertedAt`; không bỏ cuộc sau 1 ngày; không ghi
`failed`; bỏ nhánh `quoteCrm`; bỏ kiểm tổng đã lưu; bỏ trả lời từ chối đã lưu; bỏ kiểm giữ chỗ; `returned` tính là đã
giao; dòng cũ đè dòng mới; không lùi 30 s; không xét lại phí ship.

## Bằng chứng

```
$ npm run typecheck        → tsc --noEmit, không lỗi
$ npm run lint             → Checked 421 files in 56ms. No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  86 passed (86)
      Tests  668 passed (668)
$ npx vitest run src/server/crm   → Test Files 6 passed (6), Tests 159 passed (159)
```

## Quyết định thay chủ shop

1. **Gửi lại: trước cùng khóa, sau mới `queued` với khóa `<appOrderId>-q`.** Lần gửi lại đầu của hàng đợi là đúng yêu
   cầu cũ (khóa = `appOrderId`, `sync`) để nhận lại câu trả lời CRM đã lưu (kế hoạch: "gửi lại cùng khóa → nhận kết
   quả cũ"; reviewer mục 5). Chỉ khi lần đó cũng không có trả lời, đơn chuyển `queued` (QĐ15); thân khác nên phải khóa
   khác (CRM từ chối khóa cũ với thân khác, `idempotency.ErrKeyReused`). Hai khóa cùng một `externalRef`, CRM giữ một
   đơn cho mỗi `externalRef` (Task 194, `web.go` bước 1) nên không thể thành hai đơn. Đơn báo giá bằng bản sao gửi
   `queued` ngay từ đầu (khóa `-q`). Kẽ hiếm còn lại: từ chối `quote_changed` bị mất câu trả lời **và** lần gửi lại đầu
   cũng không trả lời → bản `queued` được CRM tạo theo giá CRM, `priceReview` (nhân viên kiểm giá).
2. **Tạm dừng nhận đơn, `too_fast`, `coupon_attempts_exceeded` lúc khách đang đặt**: không vào hàng đợi (hàng đợi sẽ
   lách được lệnh tạm dừng vì CRM vẫn nhận `queued`), xóa đơn ẩn và intent cục bộ (CRM không lưu gì), khách bấm lại
   cùng khóa được. Ở hàng đợi (đã `queued`) thì coi như "để sau".
2b. **Lỗi không nói gì về đơn** (401/403 khóa sai, 404, `idempotency_key_reused`, `bad_request`…): coi là "để sau",
   không bao giờ báo "khách chưa có đơn" (đơn có thể đã có từ lần gửi trước; reviewer mục 2); kéo dài → tin 10 phút, 1
   ngày. Từ chối dứt khoát chỉ là danh sách nghiệp vụ `FINAL_REFUSALS`.
2c. **Phường CRM đã bỏ giữa báo giá và đặt** → `INVALID_INPUT` (lỗi địa chỉ), không `REQUOTE_REQUIRED` (reviewer mục 3).
3. **Hàng đợi bỏ cuộc sau 1 ngày** (`failed: expired`, một tin Telegram): một quyết định giá/tồn trễ một ngày không còn
   là của khách. Hằng số `QUEUE_GIVE_UP_MS`, dễ đổi.
4. **Bận ≤ 2 s khi khách đang chờ** (503 có Retry-After ≤ 2 s, hay 409 `request_in_progress`): thử lại một lần ngay,
   cùng khóa và thân. Quá hạn (timeout) không thử ngay.
5. **Mã CRM không áp**: báo lý do, đơn tính và gửi không mã (hỏi `webQuote` lần hai) — nếu gửi mã, đơn `sync` bị
   `coupon_invalid` và khách quay vòng mãi.
6. **Báo giá bằng bản sao khi CRM không trả lời**: không áp mã (không kiểm được, hiện "Chưa kiểm tra được mã lúc
   này"), `quoted.fingerprint` rỗng, gửi `queued`; CRM tính theo số của nó và đánh `priceReview` khi lệch.
7. **Hóa đơn điện tử ở chế độ crm → `INVOICE_NOT_READY`** (hợp đồng CRM chưa có trường hóa đơn; tính năng vốn tắt theo
   `INVOICE_ENABLED`). Điểm thưởng: `pointsError: FEATURE_DISABLED`. Email người nhận không gửi CRM (hợp đồng không có).
8. **IP khách**: chỉ `cf-connecting-ip` (Cloudflare), không `x-forwarded-for`; chỉ gửi khi có mã giảm (CRM chỉ dùng
   để đếm mã sai) và nằm trong thân đơn đã lưu nên lần gửi lại giống hệt.
9. **Hủy đơn**: làm phần dữ liệu (`cancelOrder` → `{cancelled: true}` hoặc `{cancelled: false, requestRef}`), **chưa nối
   vào form "Yêu cầu hủy"** hiện có (`support/service.ts` là việc của Task 213) và câu "Đã gửi yêu cầu hủy cho shop" là
   chữ mới trên giao diện → **Cần mockup** (nối ở Task 213 sau khi chốt).
10. **Nhãn CRM → trạng thái công khai**: nhãn nội bộ (chờ duyệt giảm, chờ khách, hết hàng) → "chờ xác nhận" (như
    `webGetOrder`, QĐ25); `cancel_requested` và nhãn lạ → `ProcessingReview` ("Đơn đang được đối chiếu"); `returned` →
    `ReturnReview`. Đã giao (sinh nhật) = có ngày giao và không `returned`/`cancelled`.
11. **Trang đơn giữ số tiền của website** (cái khách đã xác nhận); trạng thái, hãng, mã vận đơn, ngày giao lấy CRM.
    Nguồn trạng thái lần đầu đọc từ 60 ngày trước.
12. **Sổ lượt mã cục bộ và `markGiftUsed` không dùng ở chế độ crm** (CRM tự ghi lượt dùng mã khi tạo đơn).
13. **Tin "Đơn web mới"** cho nhóm Sale giữ như cũ (có tên, SĐT — hành vi đã có), dòng trạng thái thành "Đã vào CRM (mã
    W…)" và "· cần kiểm giá" khi `priceReview`. Tin của hàng đợi chỉ có mã đơn web.
14. **Dòng chiến dịch**: báo giá CRM không có tên chiến dịch nên dòng chỉ có `listPrice` (gạch giá như cũ), không gắn
    `campaign`.
15. **Bảng làm tròn**: CRM đã giữ `testdata/contracts/web-campaign-rounding.json` (Task 452, bộ sinh chép nguyên văn hàm
    của website). Website giữ bản `tests/fixtures/` sinh từ engine (`UPDATE_FIXTURES=1`) và so với tệp CRM khi có
    `../crm`; **không ghi vào `apps/crm`** (Task 489 đang chạy song song ở CRM; `crm-contract.mjs` không đổi).
16. `source: "crm"` thêm vào lược đồ kết quả đặt hàng và đơn ở trình duyệt (lược đồ `strictObject`, không thêm thì trang
    kết quả hỏng); không đổi hiển thị.

## Việc phát hiện thêm

- **Chế độ crm vẫn chưa đặt được từ giao diện**: phí ship nguồn CRM còn `CRM_NOT_READY` tới **Task 214**; test dùng
  `Config.crmShipping`. Task 214 nối `shippingChoices` thật (bỏ hook khi đó nếu muốn).
- **Task 213**: form "Yêu cầu hủy" ở chế độ crm đang tạo yêu cầu cục bộ (không tới CRM) — phải gọi `api.cancelOrder`
  (cần mockup cho câu "Đã gửi yêu cầu hủy cho shop"); xem trước mã (`previewPromotion`) ở crm vẫn qua nguồn khuyến mãi
  rỗng → "mã không đúng" tới khi Task 213 kiểm mã qua `webQuote`.
- **Hiển thị chiến dịch**: thẻ/sản phẩm còn hiện giá chiến dịch cục bộ; báo giá dùng chiến dịch CRM → có thể lệch tới
  Task 463.
- `webIntakeStatus` (dải "ELIMAZ đang tạm dừng nhận đơn…") chưa dùng — cần mockup; hiện khách chỉ thấy câu
  `CHECKOUT_PAUSED` có sẵn khi bấm Đặt hàng.
- Đơn `priceReview` (gửi từ hàng đợi, CRM tính lại): trang đơn hiện số website; nên hiện số CRM (`webGetOrder`) — cần
  quyết định + mockup.
- `Config.crmShipping`, `Config.notify` là móc cho test; `crmShipping` nên bỏ khi Task 214 xong.
- Màn "Đơn cần kiểm tra" của admin chỉ biết intent Nhanh; intent CRM `failed` hiện chỉ báo Telegram.

## E2E viết sẵn, chưa chạy

Không thêm spec mới: đường crm chưa tới được nút Đặt hàng trên giao diện (phí ship ở Task 214) và bộ e2e website với
CRM là Task 218. Vì `service.ts`, `http.ts`, `features/checkout/contracts.ts` là mã chung của giỏ/đặt hàng, theo luật
"Money and orders" phải chạy lúc đóng mốc (chủ shop 24/11): `npx playwright test` (chromium, đủ bộ),
`npx playwright test -c playwright.promo.config.ts`, `npx playwright test -c playwright.webkit.config.ts`.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, kế hoạch, đối chiếu mã CRM `../crm`: `web.go` tìm theo
externalRef trước, lớp idempotency trả câu trả lời đã lưu hay `request_in_progress` trước `too_fast`/tạm dừng), chạy
tsc và vitest `src/server/crm tests/birthday.test.ts` (172/172). **Lượt 1 — KẾT LUẬN: ĐẠT**, không mục phải sửa:

1. [nên sửa] Ghi intent từ bản cũ (hai tiến trình: báo 10 phút lặp, PROCESSING đè ACCEPTED) → **đã sửa**
   (`updateCrmIntent` đọc lại trong transaction; `acceptCrm` một lần, tin "đơn mới" một lần).
2. [nên sửa] Mọi 4xx coi là từ chối → báo nhầm "khách chưa có đơn" khi khóa hỏng → **đã sửa** (`FINAL_REFUSALS`;
   reviewer đã đối chiếu từng mã có trong CRM), test 401.
3. [nên sửa] Phường không có mã CRM → vòng `REQUOTE_REQUIRED` → **đã sửa** (`INVALID_INPUT`).
4. [nên sửa] Test "báo giá trước khi chuyển" đúng tên nhưng thử quote lạ → **đã sửa**, test thật nhánh `!meta`.
5. [ghi chú] Từ chối mất câu trả lời bị biến thành đơn `queued` giá khác, lệch kế hoạch → **đã sửa**: lần gửi lại đầu
   cùng khóa, cùng thân (quyết định 1), test cả hai đường.
6. [ghi chú] Báo giá bản sao → `queued` bỏ qua kiểm của CRM: đúng QĐ15, ghi ở quyết định 6, cần chủ shop xác nhận.
7. [ghi chú] Sau sự cố, hàng đợi lách lệnh tạm dừng → **đã sửa** (`failed` + một tin), test.
8. [ghi chú] Mốc nguồn trạng thái lùi 30 s mỗi lượt khi rỗng → **đã sửa**, test.
9. [ghi chú] Bảng làm tròn so với tệp CRM thay vì chép sang CRM: quyết định 15, cần chủ shop xác nhận.
10–11. [ghi chú] Bảo mật (khóa, IP, dữ liệu cá nhân) và lược đồ trình duyệt: sạch.

**Lượt 2 (xem lại phần sửa) — KẾT LUẬN: ĐẠT**, 176/176. Còn lại:
- [nên sửa, chưa làm] Hai bản sửa chưa có test riêng: ghi từ bản cũ khi hai tiến trình đua (1) và phường bị bỏ giữa báo
  giá và đặt (3). Đột biến tương ứng ghi ở mục Test; để Task 218/kiểm đột biến M5-38.
- [ghi chú] 409 `request_in_progress` ở lần gửi lại làm chuyển `queued` → **đã sửa** (chờ tiếp cùng khóa), test.
- [ghi chú] 4xx lạ lúc khách đặt nay hiện PROCESSING (vào hàng đợi, báo 10 phút / 1 ngày) thay vì "chưa tạo đơn":
  chấp nhận (an toàn hơn báo nhầm "không có đơn").
- [ghi chú] Trang cuối toàn dòng hỏng (không ngày, không mã) thì mốc đứng, đọc lại mỗi lượt: vô hại.
