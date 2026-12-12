# Task 213 (M5-30): Mã giảm, quà sinh nhật, yêu cầu về đơn hàng qua CRM

Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 213» (đã đổi theo Task 450:
phần sinh nhật theo QĐ40/Task 468), Global Constraints, Phần F. Làn L5 (WEBSITE), sau 214 (`ebdeeca`). Nhánh `crm/m5`,
worktree `apps/storefront-crm`. Hợp đồng `contracts/crm-openapi.yaml` (khớp `../crm/openapi/openapi.yaml`,
`crm-contract --check: ok`): `webQuote` (Task 192, giới hạn đoán mã Task 482), `webCreateBirthdayBatch`/
`webMarkCouponGiven`/`webImportCoupons` (Task 197), `webRegisterBirthday`/`webBirthdayStop`/`webBirthdayOutbox`
(Task 468), `webUploadRequestFile`/`webCreateRequest`/`webListRequests`/`webReplyRequest`/`webCancelRequest`
(Task 195 + 486), `webGetOrder`/`webCancelOrder` (Task 196). Vùng tiền (mã giảm).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm` (đường cũ `nhanh`/`fixture` nguyên vẹn, không gọi Nhanh trên đường CRM):

1. **Mã giảm**: ô «Nhập mã ưu đãi» hỏi CRM (`webQuote`, không ghi gì) thay vì dữ liệu mã của website; báo giá và đơn
   đã đi qua CRM từ Task 212. Mã sinh nhật gắn SĐT dùng đúng ở báo giá/đơn của SĐT đó [WB05]; CRM từ chối mã vừa bị
   đơn khác dùng → website nhận đúng từ chối [WB11].
2. **Quà sinh nhật** (QĐ40): website gửi form ngày sinh (`webRegisterBirthday`), link dừng (`webBirthdayStop`), đọc
   quà CRM đã phát (`webBirthdayOutbox`), gửi Zalo/email như cũ rồi báo `webMarkCouponGiven`. Website **không** tự chọn
   khách, không tạo mã, không gọi Nhanh ở chế độ crm (bỏ `crmIssuer.campaign` theo Task 450). Quà CRM mặc định TẮT
   (bên CRM) nên hai bên không cùng phát.
3. **Xuất/nhập mã sinh nhật còn hạn**: `scripts/export-birthday-codes.ts` (đọc `birthday.sqlite`),
   `scripts/import-birthday-codes-to-crm.ts --dry-run|--apply` (lô 500 → `webImportCoupons`).
4. **Yêu cầu về đơn hàng** (đơn CRM): ảnh (WebP bằng sharp như cũ) → `webUploadRequestFile`; yêu cầu đổi/hỏi →
   `webCreateRequest`; trang yêu cầu đọc `webListRequests` (tin nhân viên cho khách xem) [WB04]; khách trả lời
   (`webReplyRequest`), rút yêu cầu (`webCancelRequest`); nút «Yêu cầu đổi hàng» theo `webGetOrder` (hạn, số còn đổi);
   form hủy hiện có → `webCancelOrder` (Task 212/196, QĐ18) **giữ nguyên chữ hiện có**.

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `src/server/crm/support.ts` (mới) | `uploadRequestFile` (bytes WebP, khóa = mã ảnh), `createRequest`, `listRequests`, `replyRequest`, `withdrawRequest`; `toCrmRequest` (biến thể `crm-<uuid>` → uuid; dòng câu hỏi lý do `OTHER`); `mapCrmRequest` (→ `ServiceRequest` strict; trạng thái 8 nhãn; ngày → UTC; lý do lạ → `OTHER`; `return` bỏ ra); `requestErrorOf` (mã CRM → mã lỗi form đang có); `windowDaysOf`; `429 too_fast` là từ chối, không phải "bận" |
| `src/server/support/service.ts` | Tham số `crm?: {client}`; đơn `source: "crm"` đi CRM, đơn khác giữ đường website. Bảng `support_crm` (ref CRM, phạm vi, mã đơn, băm khóa, bản chép cuối; `local=1` cho đơn CRM hủy ngay) + cột `support_attachments.crmFileId` (ALTER một lần). `checkShape` tách các kiểm không cần dữ liệu (giữ thứ tự lỗi cũ). `createCrm`, `crmRefresh` (nhớ cả yêu cầu nhân viên tạo), `crmCase` (CRM ngừng → bản chép cuối), `crmEligibility`; `list/get/reply/cancel/recover/upload/exchangeEligibility` rẽ nhánh. Ảnh: kiểm giới hạn 3/20 trước khi gửi CRM |
| `src/server/crm/client.ts`, `source.ts` | `postBytes` (thân nhị phân, Content-Type kiểm dạng); runtime chuyển tiếp |
| `src/server/commerce/service.ts` | `previewCrm` (ô mã ở crm: `webQuote` phí 0, IP Cloudflare, SĐT khi có; `bound_other` khi chưa có SĐT → quà website đã gửi (`crmGiftHint`) hiện số tiền; CRM ngừng → `UNAVAILABLE`; 429 → `RATE_LIMITED`); `previewPromotion(input, ctx)`; `crmClient()` |
| `src/server/commerce/http.ts` | Truyền client CRM vào `createSupport`; tin Telegram dòng cuối "Xử lý trong CRM…" / "CRM đã hủy đơn ngay" cho đơn CRM |
| `src/app/api/engagement/[...path]/route.ts` | Ô mã: nhận `mobile` (`^0\d{9}$`, tùy chọn), truyền `trustedClientIp`; giới hạn tần suất bật cả ở crm (`commerceMode() !== "fixture"`, Nhanh như cũ); link dừng → `stopBirthdayAny` |
| `src/components/Checkout.tsx` | Gửi `mobile` vào ô mã khi SĐT đã đúng dạng — **không đổi hiển thị** |
| `src/server/crm/birthdays.ts` (mới) | `queueRegistration`/`queueStop` (kv `crm-reg:`, `crm-stop:`), `pushBirthdays` (khóa = sha256 theo SĐT/mã dừng; từ chối dứt khoát → bỏ, ghi mã CRM; không trả lời → giữ), `stopWithCrm`, `sendCrmGifts` (outbox ≤ 100; mỗi kênh một lần, ghi `sent/off/failed` theo mã; ≥ 1 kênh `sent` → `webMarkCouponGiven`; quà hết hạn bỏ qua; kv `crm-gift:` cũng là gợi ý cho ô mã), `giftHint` |
| `src/server/birthday/service.ts` | crm: `saveBirthday` xếp hàng đăng ký **chỉ khi vừa lưu mới** (đăng ký trước khi chuyển do Task 466/467 chuyển) và gửi ngay (nền); `runGiftsNow` → `runCrmGifts` (khóa `gifts` như cũ); crm thiếu cài đặt → `CRM_SETTINGS_MISSING`, không phát gì (không rơi về Nhanh dù `COMMERCE_MODE=nhanh`); `stopBirthdayAny`, `crmGiftHint` |
| `src/server/birthday/store.ts` | `kvPrefix` |
| `scripts/export-birthday-codes.ts`, `scripts/import-birthday-codes-to-crm.ts` (mới) | Tự chứa (Node chạy thẳng `.ts`); xuất: mã chưa hết hạn kèm `used`, `givenAt`, `batchName`, không SĐT; nhập: kiểm cả tệp trước khi gửi, lô 500, bận → gửi lại cùng khóa ≤ 5 lần, mỗi lượt chạy khóa mới (số đếm tươi), không in khóa dịch vụ |
| `tests/support/fake-crm.ts` | Ảnh, yêu cầu (luật hạn, số còn đổi, ảnh bắt buộc, hủy trùng, `too_fast`, trả lời/rút), sinh nhật, outbox, đã trao, nhập mã; thân `image/*` giữ bytes |
| Test (mới) | `src/server/crm/support.test.ts` (21), `birthdays.test.ts` (19), `promotions.test.ts` (9); e2e viết sẵn `tests/e2e-promo/coupon-phone.spec.ts` |

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, CSS, chữ trên giao diện.

## Test

Chạy được (vitest, CRM giả là máy chủ HTTP thật):

- **Yêu cầu về đơn [WB04]** (`support.test.ts`): đổi hàng 2 ảnh → đúng thứ tự 2 lần tải lên (WebP, khóa = mã ảnh)
  rồi 1 lần tạo, thân có `fileIds` của CRM, biến thể uuid, lý do dòng, `conditionConfirmed`; ảnh thành của yêu cầu;
  cùng khóa → CRM nhận một yêu cầu, khóa cùng mà nội dung khác → `IDEMPOTENCY_CONFLICT`; CRM ngừng → 503, không lưu gì,
  bật lại cùng khóa → một yêu cầu; CRM ghi rồi mất câu trả lời → gửi lại cùng khóa → yêu cầu cũ; từ chối
  `window_closed`/`qty_exceeded`/`photo_required`/`file_rejected`/`too_fast`/mã lạ → chữ form đang có; log chỉ có mã
  CRM, không có lời khách; lỗi thiếu ảnh của website vẫn chặn trước CRM; tin nhân viên + `needs_info` hiện ở trang yêu
  cầu, khách trả lời → `in_review`, bấm đúp một tin; khách rút; nhân viên đã nhận → không rút được; yêu cầu nhân viên tạo
  trong CRM hiện và mở được, `return` bị bỏ; CRM ngừng → bản chép cuối, trả lời → 503; người khác → 404; `recover`
  theo khóa. Form hủy: có vận đơn → yêu cầu hủy `YC-…` (RECEIVED), ghi chú `[lý do] lời nhắn`; chưa gửi hãng → hủy ngay
  (`HUY-…`, RESOLVED, không rút được, gửi lại không gọi CRM lần hai); `cannot_cancel` → `NOT_ELIGIBLE`; CRM ngừng → 503;
  mất câu trả lời → cùng khóa → kết quả đã lưu. Đổi hàng: trong hạn (số còn đổi theo dòng, hạn của CRM, 7 ngày), quá
  hạn `EXPIRED`, chưa giao `NOT_DELIVERED`, hết số `NOTHING_LEFT`, CRM ngừng 503. Ảnh: CRM ngừng → 503, không giữ;
  ảnh thứ 4 bị chặn trước khi hỏi CRM; ảnh cũ (không mã CRM) không đi kèm yêu cầu CRM. Đơn không phải đơn CRM → đường
  website, không gọi CRM. Mảnh lẻ: ánh xạ, thân CRM, mã lỗi.
- **Mã giảm [WB05] [WB11]** (`promotions.test.ts`, qua `createCommerce` chế độ crm): ô mã hỏi `webQuote` (phí 0, IP
  Cloudflare, không SĐT khi chưa có) và hiện số của CRM; từ chối → `EXPIRED`/`USED_UP`/`NOT_FOUND`; CRM ngừng →
  `UNAVAILABLE`; 429 → `RATE_LIMITED`; mã mẫu của website (`ELIMAZTHU10`) không được dùng; mã sinh nhật gắn SĐT: có SĐT
  đúng → áp, SĐT khác → `OTHER_PHONE` (kể cả khi có gợi ý); chưa có SĐT: không gợi ý → `OTHER_PHONE`, quà website đã
  gửi → hiện số tiền, dưới mức tối thiểu → `MIN_ORDER`; báo giá + đặt với SĐT đó → giảm 100.000, đơn mang mã và SĐT;
  SĐT khác → báo giá không mã; mã bị đơn khác dùng giữa báo giá và đặt → CRM `coupon_invalid` → `REQUOTE_REQUIRED`,
  không đơn, báo giá lại `USED_UP` [WB11]; nối dây như trang đơn (`crmClient`, `authorizedOrder` → `source: crm` →
  `webCreateRequest`).
- **Sinh nhật** (`birthdays.test.ts`): form mới → `webRegisterBirthday` (khóa sha256, không email khi chỉ Zalo), đăng ký
  cũ trước khi chuyển → không gửi; SĐT không vào log; CRM ngừng → giữ, lượt sau gửi đúng một lần; `invalid_phone` →
  bỏ, báo mã; lượt quà ở crm (dù `COMMERCE_MODE=nhanh`): không lô, không mã website, chỉ đọc outbox; thiếu cài đặt →
  `CRM_SETTINGS_MISSING`, không gọi gì; outbox: mỗi kênh một lần, nội dung gửi (tên, SĐT `0…`, mã, hạn ngày cuối, link,
  link dừng bằng mã CRM), rồi đã trao; lần hai không gửi lại; mất câu trả lời "đã trao" → lượt sau đánh lại, không
  nhắn lại; không kênh nào tới khách → không đánh đã trao, không thử lại; quà đã hết hạn không gửi; outbox không trả
  lời → báo. Link dừng: mã CRM → dừng ở CRM; mã lạ → false; CRM ngừng → xếp hàng, lượt sau gửi; mã của website trước
  khi chuyển → dừng bản của website. Gợi ý ô mã chỉ khi còn hạn.
- **Xuất/nhập mã** (`birthdays.test.ts`): 3 còn hạn, 1 hết hạn, 1 đã dùng → xuất 4 (mã đã dùng `used: true`), dạng
  CRM (`fixed`, `minSubtotal`, `batchName`, hạn 0:00 giờ VN sau ngày cuối), không SĐT; chạy khô không gửi gì, in lô;
  `--apply` 501 mã → lô 500 + 1, chạy lại → bỏ qua 500, xung đột điều khoản được báo; tệp sai (mã trùng, giá trị 0) bị
  từ chối trước khi gửi; bận → gửi lại cùng khóa; từ chối → dừng với thông báo.
- Đường cũ (`nhanh`, `fixture`): toàn bộ test cũ đạt nguyên.

Kiểm đột biến (sửa tạm, chạy ba tệp test mới, trả lại): 9/11 bị bắt — bỏ kiểm `source: crm`; bỏ "mỗi kênh một lần";
gửi lại đăng ký cũ; crm thiếu cài đặt rơi về đường cũ; bỏ `!mobile` ở gợi ý; bỏ giới hạn ảnh trước CRM; gửi quà hết
hạn; danh sách lúc CRM trả lời lẫn bản chép; bỏ kiểm ảnh có mã CRM; `too_fast` coi là bận. Hai còn sống, vô hại: bỏ kiểm
`state.given` (mã đã trao rời outbox của CRM, khóa cùng → CRM trả lại kết quả cũ); bỏ đọc lại khóa trong transaction
(chỉ khi hai lần gửi cùng khóa chạy song song; chỉ mục UNIQUE vẫn chặn dòng thứ hai).

## Bằng chứng

```
$ npm run typecheck        → tsc --noEmit, không lỗi
$ npm run lint             → Checked 429 files in 60ms. No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  90 passed (90)
      Tests  740 passed (740)
$ npx vitest run src/server/crm/support.test.ts src/server/crm/birthdays.test.ts src/server/crm/promotions.test.ts
      Tests  49 passed (49)
```

## Quyết định thay chủ shop

1. **Form hủy → `webCancelOrder`** (QĐ18 của kế hoạch Task 196): đơn chưa gửi hãng CRM hủy ngay; đã gửi hãng → yêu cầu
   hủy cho nhân viên. Giao diện **giữ chữ hiện có**: yêu cầu hủy hiện như hồ sơ «ĐÃ TIẾP NHẬN … Tiếp nhận yêu cầu chưa
   đồng nghĩa đơn đã được hủy.»; hủy ngay hiện hồ sơ «ĐÃ XỬ LÝ — ELIMAZ đã hoàn tất xử lý hồ sơ này.» (mã `HUY-…`,
   chỉ có ở website). Câu mới «Đã gửi yêu cầu hủy cho shop» **không** đưa lên (Cần mockup nếu muốn đổi chữ). Hành vi
   "hủy ngay khi chưa gửi hãng" là thay đổi hành vi so với website hiện nay (trước: nhân viên quyết) → **cần chủ shop
   OK riêng** trước đêm mở; đổi lại chỉ một nhánh trong `createCrm` (gọi `webCreateRequest` kind `cancel`).
   Lý do và lời nhắn vào ghi chú `[CHANGED_MIND] …` (≤ 500, hợp đồng chỉ có `note`). Ảnh kèm form hủy chỉ ở website
   (`webCancelOrder` không nhận tệp).
2. **Yêu cầu đơn CRM khi CRM ngừng**: tạo/trả lời/rút → 503 (chữ lỗi chung hiện có), không xếp hàng (khách thấy ngay,
   gửi lại cùng khóa an toàn); xem → bản chép cuối.
3. **Đổi hàng theo CRM**: số còn đổi, hạn, số ngày lấy từ `webGetOrder`; CRM ngừng → 503 (không đoán bằng dữ liệu
   website, CRM là bên quyết khi tạo).
4. **Yêu cầu "trả hàng" (`return`)** do nhân viên tạo không hiện trên website (website không có chữ/màn trả hàng → Cần
   mockup nếu muốn hiện).
5. **Ô mã trước khi có SĐT**: mã sinh nhật gắn SĐT mà website đã gửi (outbox) hiện số tiền như hành vi cũ («hộp mã hiện
   giảm, báo giá và đặt hàng quyết theo SĐT»); mã gắn SĐT khác mà website không biết → `OTHER_PHONE` (chữ có sẵn).
   Trình duyệt gửi thêm `mobile` khi SĐT đã đúng dạng (không đổi hiển thị).
6. **Đăng ký sinh nhật**: chỉ gửi CRM đăng ký lưu **sau** khi chuyển nguồn; đăng ký cũ để Task 466/467 chuyển (gửi lại
   qua `webRegisterBirthday` sẽ đặt lại ngày đăng ký → mất `min_lead_days`).
7. **Quà sinh nhật**: chỉ đánh "đã trao" khi ≥ 1 kênh đã gửi tới khách; quà không kênh nào tới được ở lại "Cần nhắn" của
   CRM cho nhân viên; kênh lỗi không thử lại (như website hiện nay).
8. **crm thiếu `CRM_API_URL`/`CRM_SERVICE_KEY`**: lượt quà không làm gì (`CRM_SETTINGS_MISSING`), không rơi về Nhanh hay
   mã của website.
9. **Script nhập**: mỗi lượt chạy dùng khóa mới cho từng lô (số Inserted/Skipped/Conflicts tươi, CRM tự bỏ qua mã đã
   có); trong một lượt, lô bận gửi lại cùng khóa. `givenAt` lấy lúc website gán mã (lúc đó website đã báo Nhanh "đã
   tặng").
11. **Mã sinh nhật nhập sang CRM không gắn SĐT** (hợp đồng `webImportCoupons` không có trường SĐT): sau khi nhập, ai có
    mã cũng dùng được (mất luật "chỉ SĐT được tặng"; vẫn một lần, chỉ kênh web). Chọn: vẫn nhập (khách đã nhận mã vẫn
    dùng được — an toàn cho khách, rủi ro tiền ≤ một mệnh giá mỗi mã lộ); **cần chủ shop xác nhận trước `--apply`**,
    hoặc CRM thêm `boundPhone` vào `WebCouponImportItem` (việc phát hiện 6).
12. **Lỗi khóa/quyền/đơn chưa có ở CRM** (401, 403, 404) ở yêu cầu về đơn và đăng ký sinh nhật: coi là "thử lại sau"
    (503 cho khách; đăng ký/dừng giữ trong hàng đợi), chỉ mã nghiệp vụ (`invalid_phone`, `invalid_input`, dừng
    `not_found`) mới bỏ. Form hủy của đơn CRM: CRM quyết còn hủy được không (gửi lại sau khi CRM đã hủy vẫn nhận kết quả
    đã lưu). Trả lời "Cần bổ sung": khóa theo số câu hỏi của nhân viên (cùng câu trả lời cho câu hỏi mới vẫn gửi).
13. **Ô mã**: khách gõ SĐT khác SĐT được tặng → «Mã quà sinh nhật chỉ dùng cho đơn giao tới số điện thoại được tặng mã.»
    (chữ có sẵn) và link quà **được giữ** (trước: bỏ khi mã không áp) — thay đổi hành vi nhỏ, không đổi chữ.
14. Cột `crmFileId` chỉ thêm khi chạy chế độ crm (bản đang chạy và bản rút về ghi 6 giá trị); hàng đợi mã dừng tối đa
    500; quà đánh dấu `sending` trước khi gửi (đứt giữa chừng → không gửi lại, quà ở "Cần nhắn").
10. Tên tệp: phần sinh nhật ở `src/server/crm/birthdays.ts` (kế hoạch ghi `issuer.ts`/`promotions.ts`, nhưng Task 450 bỏ
    `crmIssuer.campaign`; ô mã nằm trong `commerce/service.ts` cạnh báo giá CRM của Task 212).

## Việc phát hiện thêm

1. Cài đặt quà (mệnh giá, số ngày, mức tối thiểu) hiện ở trang kết quả đơn vẫn đọc cài đặt **của website**; quà thật do
   CRM phát theo `birthday_settings` → hai nơi phải khớp tới khi Task 466/468 chuyển hẳn (đề xuất: đọc cài đặt từ CRM
   — hợp đồng chưa có operation đọc cho website).
2. Mã dừng của khách đăng ký trước khi chuyển là mã của website; Task 466/467 cần mang trạng thái "đã dừng" sang CRM,
   nếu không khách đã dừng vẫn có thể nhận quà CRM.
3. Mã sinh nhật dùng tại quầy qua Nhanh không có trong `birthday.sqlite` (website chỉ biết đơn web) → xuất ra
   `used: false`; cần đối chiếu với Nhanh trước `--apply` (hoặc chấp nhận).
4. `webCancelOrder` không nhận ảnh; muốn nhân viên thấy ảnh của form hủy cần CRM thêm trường (Task 486 trở đi).
5. Trang admin website (yêu cầu, sinh nhật) không thấy dữ liệu CRM — đúng hướng Task 450/465 (chặn ghi admin).
6. Hợp đồng `webImportCoupons` thiếu SĐT gắn mã (quyết định 11) — đề xuất CRM thêm `boundPhone`.
7. `webBirthdayOutbox` trả quà cũ nhất chưa trao, không con trỏ: quà không kênh nào gửi được nằm lại tới hết hạn; nếu
   ≥ 500 quà kẹt, quà mới không được đọc. Website đọc tối đa 500; CRM nên có con trỏ hoặc loại quà website đã thử.
8. Bản đang chạy (`apps/storefront`) ghi `support_attachments` bằng `VALUES` 6 giá trị: nếu từng chạy crm rồi rút về
   bản cũ trên cùng dữ liệu, cần bỏ cột `crmFileId` trước (hướng dẫn rút bản của Task 221/222).

## E2E viết sẵn, chưa chạy

- `tests/e2e-promo/coupon-phone.spec.ts` (bộ promo, 390 và 1512): ô mã gửi `mobile` chỉ khi SĐT đã đủ dạng, giá và chữ
  không đổi.
- Vùng tiền (mã giảm, `service.ts`, `Checkout.tsx`): lúc đóng mốc chạy đủ ba bộ (chủ shop 24/11): `npx playwright test`,
  `npx playwright test -c playwright.promo.config.ts`, `npx playwright test -c playwright.webkit.config.ts`; các spec
  đụng tới: `tests/e2e-promo/promotions.spec.ts`, `birthday.spec.ts`, `tests/e2e/support.spec.ts`, `tests/e2e/support-reply.spec.ts` (đường fixture
  không đổi). Ca với CRM thật (form hủy, yêu cầu, outbox) là Task 218 (môi trường `COMMERCE_SOURCE=crm`).

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, kế hoạch, hợp đồng, mã CRM `../crm`; chạy tsc, vitest
44/44). **Lượt 1 — KẾT LUẬN: CHƯA ĐẠT**:

1. [phải sửa] `pushBirthdays` bỏ mọi 4xx (401 khóa sai → mất đăng ký và lệnh dừng) → **đã sửa**: chỉ mã nghiệp vụ, test
   401/403.
2. [nên sửa] ALTER `crmFileId` chạy cả ở nhanh/fixture (rút bản → tải ảnh lỗi) → **đã sửa** (chỉ crm, test 6 cột);
   việc phát hiện 8.
3. [nên sửa] Outbox 100 quà cũ nhất có thể kẹt → đọc 500; việc phát hiện 7 (cần CRM).
4. [nên sửa] Mã nhập mất gắn SĐT → quyết định 11, việc phát hiện 6 (chủ shop/CRM).
5. [nên sửa] Hủy gửi lại sau khi CRM đã hủy bị chặn ở website → **đã sửa** (CRM quyết), test.
6. [nên sửa] Khóa trả lời theo nội dung → **đã sửa** (theo số câu hỏi nhân viên), test hai vòng.
7. [nên sửa] Hàng đợi mã dừng không trần → **đã sửa** (500), test.
8. [ghi chú] 429 của ô mã thành 503 ở route → **đã sửa** (route đổi thành `RATE_LIMITED` 429).
9. [ghi chú] 401/403/404 thành "dữ liệu sai" → **đã sửa** (thử lại sau), test.
10. [ghi chú] Hủy ngay cần chủ shop OK (quyết định 1); ô mã bỏ link quà khi SĐT khác → **đã sửa** (giữ link),
    quyết định 13.
11. [ghi chú] Gửi hai lần khi đứt giữa chừng → **đã sửa** (`sending`), test.
12–14. Bảo mật, đường cũ, ánh xạ: sạch; e2e ba bộ lúc đóng mốc.

**Lượt 2 — KẾT LUẬN: ĐẠT** (tsc sạch, vitest 49/49): chín mục đã sửa đúng, không lỗi mới phải sửa. Ghi chú: (a) 404
`not_found` của yêu cầu cũng thành "thử lại sau" (hiếm, ref luôn lấy từ CRM); (b) **thứ tự triển khai: CRM trước,
website sau** (đường CRM chưa có → 404 → mã dừng trong hàng đợi bị bỏ); (c) 4xx khác giữ và gửi lại mỗi lượt (hàng
đợi khóa theo SĐT, không phình); (d) còn mở: quyết định 1, 11, việc phát hiện 7, ba bộ e2e trước khi triển khai.
