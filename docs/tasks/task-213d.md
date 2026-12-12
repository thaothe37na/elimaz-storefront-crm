# Task 213d — Thẻ quà sinh nhật đọc cài đặt từ CRM (CRM Task 512)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (task do điều phối M5 cấp đêm 27/11,
không có mục riêng). Nguồn: `docs/tasks/task-213.md` «Việc phát hiện thêm» 1; phía CRM: `apps/crm/docs/tasks/task-512.md`
(main e47ee485, operation `webBirthdaySettings` `GET /api/v1/web/birthdays/settings`, ETag/304, đệm 60 s).

## Mục tiêu

Ở nguồn CRM (`COMMERCE_SOURCE=crm`) thẻ quà sinh nhật trên trang kết quả đơn (mệnh giá, đơn tối thiểu, số ngày dùng,
số ngày gửi trước, dòng «khoảng ngày …» khi đã lưu) và việc nhận form sinh nhật đi theo cài đặt quà **của CRM**, không
theo cài đặt website. Nguồn Nhanh/fixture giữ nguyên. Không đổi giao diện (cùng thẻ, cùng chữ; chỉ đổi nguồn số) →
không cần mockup.

## Ảnh hưởng

- Mới `src/server/crm/birthday-settings.ts`: `createCrmBirthdaySettings({client, now})` → `get(): GiftSettings | null`.
  Nhớ trong tiến trình 60 s; hết hạn hỏi lại kèm `If-None-Match`, 304 giữ bản nhớ; lỗi → bản nhớ gần nhất, chưa có → `null`;
  sau lỗi 15 s mới hỏi lại; nhiều yêu cầu cùng lúc chung một lần hỏi. Đọc bằng `z.object` (không strict): chỉ lấy 6 trường,
  trường thừa bị bỏ; giá trị ngoài khoảng (cùng khoảng với `giftSettingsSchema` và CHECK của CRM) → coi như lỗi.
- `src/server/birthday/service.ts`: thêm `giftSettings(store)` (crm → bộ đọc CRM, một bộ cho tiến trình theo URL+khóa;
  thiếu cài đặt CRM → `null`; chế độ khác → `store.settings()` như cũ). `birthdayView`, `saveBirthday`, `declineBirthday`
  thành `async` (chỗ gọi duy nhất: `src/server/commerce/http.ts` route `orders/:ref/birthday`, đã `await`).
- Không đụng: `crmGiftHint` (lấy số từ chính quà CRM đã gửi), job Nhanh (`job.ts`), admin (`birthdays/*` ghi đã 410
  `moved_to_crm` ở nguồn CRM; màn đọc admin vẫn là dữ liệu website — xem Việc phát hiện thêm 2).
- Hợp đồng: commit riêng 7e0c01a (`contracts/crm-openapi.yaml`, `contracts.gen.ts`), không đổi hành vi.
- CRM giả `tests/support/fake-crm.ts`: `state.birthdaySettings` (mặc định = mặc định CRM, `enabled:false`) + handler
  `webBirthdaySettings` có ETag/304.
- Test sửa: `src/server/crm/birthdays.test.ts` — bật quà ở CRM giả, `await saveBirthday`, ca «CRM down → kept» nạp bản nhớ
  trước khi CRM ngừng (đúng tình huống thật: khách thấy thẻ rồi mới gửi form). Không nới kiểm tra nào.

## Test

`src/server/crm/birthday-settings.test.ts` (12 ca, CRM giả): số theo CRM, nhớ 60 s, `If-None-Match` + 304 giữ bản nhớ,
CRM đổi số → lần hỏi sau thấy số mới; CRM lỗi có bản nhớ → bản nhớ và chờ 15 s; CRM lỗi chưa có bản nhớ (ngừng, 500,
treo, thiếu trường, sai kiểu, ngoài khoảng, 304 không lời hỏi) → `null`; câu trả lời hỏng sau câu tốt → giữ câu tốt; trường
thừa (`version`, `updatedBy`, `updatedByName`, trường mới) bị bỏ, không từ chối; chung một lần hỏi; thẻ ở nguồn CRM hiện
số CRM (cả dòng đã lưu: «khoảng ngày 25/12» theo `daysBefore` 5 của CRM, không 23/12 theo website; `minLeadDays` 10
của CRM nhận quà năm nay khi website 30 sẽ dời sang năm sau); CRM tắt → không thẻ, form 409 `BIRTHDAY_OFF`; CRM chưa từng trả lời → không thẻ (không lấy số
website thay); nguồn CRM thiếu khóa → không thẻ, không gọi; nguồn Nhanh → số website, không gọi CRM.

## Bằng chứng

| Lệnh | Kết quả |
|---|---|
| `node scripts/crm-contract.mjs` rồi `--check` | `crm-contract --check: ok`; diff chỉ thêm `webBirthdaySettings` + `BirthdaySettingsFields` |
| `npx vitest run src/server/crm/birthday-settings.test.ts` | `Tests 12 passed (12)` |
| `npx vitest run src/server/crm/birthdays.test.ts tests/birthday.test.ts src/server/crm/birthday-outbox.test.ts src/server/crm/orders.test.ts src/server/crm/promotions.test.ts` | trước khi sửa test cũ: 2 ca đỏ (đúng dự đoán: CRM mặc định tắt); sau: `Tests 19 passed (19)` cho `birthdays.test.ts` |
| Đột biến (8): `strictObject`; bỏ ETag; bỏ hạn hỏi lại 15 s; không lưu bản nhớ; bỏ nhánh CRM; nguồn CRM thiếu khóa → số website; form theo cài đặt website; 304 khi chưa nhớ coi là tốt | 7/8 bị bắt (1–7 ca đỏ mỗi đột biến). Đột biến 304 sống: tương đương về kết quả (vẫn `null`), chỉ đổi lúc hỏi lại 15 s → 60 s. Sau review: đột biến «dòng đã lưu dùng cài đặt website» → `1 failed | 11 passed` |
| `npm run typecheck` | không lỗi |
| `npm run lint` | `Checked 444 files … No fixes applied.` |
| `npm test` (cả bộ, chạy lại sau sửa của review) | `crm-contract --check: ok`; `Test Files 101 passed (101)`; `Tests 923 passed (923)` |

## Quyết định thay chủ shop

1. **CRM lỗi/không trả lời và tiến trình chưa từng có bản nhớ → ẨN thẻ** (`state: "off"`), form trả 409 `BIRTHDAY_OFF`;
   không dùng cài đặt website thay (có thể sai so với quà CRM sẽ phát). Có bản nhớ → dùng bản nhớ gần nhất (không hết hạn
   khi CRM ngừng; CRM là bên phát quà, số đổi hiếm). Đảo ngược dễ: một dòng trong `giftSettings`.
2. **Form sinh nhật cũng theo `enabled` của CRM** (không chỉ thẻ): CRM tắt quà thì website không nhận đăng ký mới mà CRM sẽ
   không phát. Đăng ký vẫn đi hàng đợi `pushBirthdays` như Task 213.
3. **Nhớ trong tiến trình (không ghi `crm.sqlite`)**, 60 s như CRM, chờ 15 s sau lỗi (như `CAMPAIGNS_RETRY_MS`). Khởi động
   lại khi CRM đang ngừng → thẻ ẩn tới khi CRM trả lời — an toàn hơn hiện số cũ.
4. **Câu trả lời ngoài khoảng hợp lệ** (vd. `amount` < 10.000) → coi như lỗi (giữ bản nhớ / ẩn thẻ), không hiện; khoảng
   giống CHECK của CRM nên chỉ xảy ra khi CRM đổi luật — khi ấy cần cập nhật website.
5. **Chờ CRM trong lời gọi** (tối đa 4 s, timeout của client) khi bản nhớ hết hạn, thay vì trả bản cũ rồi làm mới nền: thẻ
   nạp riêng qua `GET /orders/:ref/birthday`, không chặn trang; sau lỗi 15 s không gọi lại.

## Sổ tay đêm mở (bắt buộc)

- **Mặc định của CRM là TẮT** (`enabled=false`, CRM Task 512 QĐ2; website mặc định bật). Trước khi đặt
  `COMMERCE_SOURCE=crm`, nhân viên phải **lưu cài đặt quà sinh nhật ở CRM** (màn Sinh nhật, Task 468) với `enabled=true` và
  đúng mệnh giá/đơn tối thiểu/số ngày như website đang dùng (xuất ở Task 466 `giftSettings`). Không làm → thẻ quà biến mất
  trên trang kết quả đơn và form trả `BIRTHDAY_OFF`.
- Kiểm sau khi bật: mở trang kết quả của một đơn → thẻ hiện đúng số của CRM. Đổi số ở CRM → website thấy sau ≤ 2 phút
  (60 s đệm CRM + 60 s nhớ website).

## Việc phát hiện thêm

1. Khóa dịch vụ website phải có `web.catalog.read` (CRM Task 512 QĐ1); khóa hiện dùng cho danh mục đã có quyền này.
2. Màn admin website «Sinh nhật khách» (đọc) ở nguồn CRM vẫn tính lịch gửi theo cài đặt website và dữ liệu website — đúng
   hướng Task 450/465 (nhân viên xem ở CRM); không sửa ở đây.
3. Website vẫn giữ `giftSettingsSchema` strict cho admin (đường Nhanh) — không ảnh hưởng đường CRM (CRM Task 512 việc 2
   đã xử lý bằng cách đọc không strict).

## E2E viết sẵn, chưa chạy

(không có: kế hoạch không đòi e2e cho task này; giao diện không đổi. Lúc đóng mốc, `tests/e2e-promo/birthday.spec.ts` và
`result-layout.spec.ts` chạy ở bộ promo như Task 213 — đường fixture không đổi.)

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, hợp đồng và task-512 của CRM, client; chạy vitest 49/49 ba
tệp sinh nhật, typecheck). **Lượt 1 — KẾT LUẬN: ĐẠT**, không phát hiện phải sửa. Đã kiểm: chỗ gọi `birthdayView`/
`saveBirthday`/`declineBirthday` chỉ ở `commerce/http.ts` và đã `await`; không sót chỗ đọc cài đặt quà ở nguồn CRM (job
Nhanh, admin, `crmGiftHint` đúng như ghi); đọc đúng 6 trường không strict, khoảng trùng CHECK CRM; 304/bản nhớ/lỗi/chung
một lần hỏi đúng; khóa dịch vụ chỉ trong bộ nhớ và header, không log; nguồn Nhanh không gọi CRM.
Ghi chú không bắt buộc: (1) ca «dòng đã lưu» chỉ kiểm `amount` → **đã sửa**: cố định `now`, kiểm `firstSend: "25/12"`,
`nextYear: false` và ca `minLeadDays`; đột biến xác nhận bắt được. (2) bộ đọc dùng chung tiến trình, test dựa vào cổng
riêng của mỗi CRM giả — giữ nguyên. (3) CRM ngừng mà có bản nhớ: cứ 15 s một lời gọi thẻ chờ tới timeout 4 s — đã ghi ở
Quyết định 5, chấp nhận. (4) `saveBirthday` đọc cài đặt hai lần (lần hai từ bản nhớ) — vô hại.
