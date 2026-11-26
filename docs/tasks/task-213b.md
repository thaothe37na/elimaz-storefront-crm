# Task 213b: website dùng outbox con trỏ, báo quà lỗi, mã gắn SĐT, nhập hồ sơ sinh nhật cũ (CRM 491)

Làn WEBSITE của M5, nhánh `crm/m5`, worktree `apps/storefront-crm`. Đây là phía website của việc phát hiện thêm 2, 6, 7
(và quyết định 11) trong `docs/tasks/task-213.md`. CRM Task 491 (`apps/crm` main `932917e5`, chỉ đọc:
`apps/crm/docs/tasks/task-491.md`, `apps/crm/openapi/openapi.yaml`). Kế hoạch
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` không có mục riêng «Task 213b»: phạm vi lấy từ lời giao
việc của điều phối M5 (đêm 27/11) cùng Global Constraints và Phần F.

## Mục tiêu

1. Đồng bộ hợp đồng CRM (Task 491) vào client website, không đổi hành vi (commit riêng `a02ede6`).
2. Đọc outbox quà sinh nhật theo con trỏ `cursor`/`nextCursor` tới hết trang, có giới hạn mỗi lượt.
3. Quà không kênh nào tới khách → báo `webBirthdayGiftFailed` (khóa chống trùng theo mã và lượt), để quà lỗi không chặn
   quà mới; thay cho việc chỉ nhớ cục bộ.
4. Xuất/nhập mã sinh nhật còn hạn gửi `boundPhone` cho `webImportCoupons`.
5. Lệnh nhập hồ sơ sinh nhật cũ sang CRM (`webImportBirthdays`), giữ mã dừng và trạng thái đã dừng; mặc định chạy khô,
   `--apply` mới ghi; chỉ dùng ở đêm mở.

Không đổi giao diện shopper (không cần mockup). Đường Nhanh/fixture không đổi (chỉ chạy khi `COMMERCE_SOURCE=crm`, và hai
script chạy tay).

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `contracts/crm-openapi.yaml`, `src/server/crm/contracts.gen.ts` | Sinh lại bằng `npm run crm:contract` (commit `a02ede6`): `cursor`/`nextCursor` của `webBirthdayOutbox`, `webBirthdayGiftFailed`, `webImportBirthdays`, `boundPhone` của `WebCouponImportItem`, thêm mã lỗi M4 `conversation_customer_mismatch` đã có ở CRM main |
| `src/server/crm/birthdays.ts` | `sendCrmGifts`: đọc outbox theo trang (`OUTBOX_PAGE` 200, tối đa `OUTBOX_MAX_PAGES` 10, dừng ngay khi đã thử gửi `GIFTS_PER_RUN` 500 quà (kiểm từng quà); con trỏ không đổi/trang rỗng → dừng; mã trùng giữa các trang bỏ qua); có kênh `sent` → đánh đã trao (kể cả kênh kia kẹt `sending`); quà không kênh nào tới (`failed`/`off`, không có `sending`) → `failPending` rồi `webBirthdayGiftFailed` khóa `sha256("gift-failed:<mã>:<lượt>")`; CRM trả lời → lượt đóng, số lượt theo số CRM đếm (`max(failures, lượt)`), kênh lỗi/tắt về `null` (trừ khi CRM nói `given`) để lượt sau (khi CRM đưa quà trở lại) gửi lại; không trả lời → lượt sau gửi lại cùng khóa trước khi làm gì khác; câu trả lời cũ (replayed) mà quà đã quay lại → đi tiếp lượt mới; `given: true` → ngừng; 404 → bỏ chờ. `CrmGiftRun.reportedFailed` (tùy chọn) |
| `scripts/export-birthday-codes.ts` | Mỗi mã kèm `boundPhone` (SĐT được tặng); ghi chú tệp có SĐT, để ngoài repo, xóa sau khi nhập |
| `scripts/import-birthday-codes-to-crm.ts` | `boundPhone` **bắt buộc**, kiểm như `customer.NormalizePhone` của CRM (`0`/`84`/`+84` rồi 9–10 chữ số không bắt đầu bằng 0) trước khi gửi; `runId` ngẫu nhiên (khóa là băm của lô có SĐT, không được đoán từ lô) |
| `scripts/import-birthdays-to-crm.ts` (mới) | Đọc bản sao riêng (thư mục tạm 0700, xóa sau) của `birthday.sqlite` + `commerce.sqlite`/`crm.sqlite`/`nhanh.sqlite` (cờ `legacyDelivered` qua `deliveredPhones`); `buildBirthdayImport` (bỏ «Không, cảm ơn», loại dòng CRM sẽ từ chối và ghi vị trí: SĐT theo luật `NormalizePhone`, ngày sai như 31/4, mã dừng sai mẫu, ngày giờ; email chỉ gửi khi qua mẫu dot-atom như `mail.ParseAddress` của CRM, `mail` chỉ khi có email đó); `importBirthdays` (khô mặc định, lô 500, bận → cùng khóa ≤ 5 lần, từ chối → dừng với mã CRM); in số đếm và vị trí dòng, không SĐT/tên/email/mã dừng/khóa dịch vụ |
| `tests/support/fake-crm.ts` | `crmPhone` (chuẩn hóa như CRM) cho mã nhập và hồ sơ nhập; hồ sơ đăng ký qua form (mã dừng CRM) thắng khi nhập (conflict, vẫn dừng); outbox keyset có `nextCursor`, ẩn quà đang chờ `retryAt`/đã 3 lần lỗi; `webBirthdayGiftFailed` (đếm 1–3, 6 giờ); `webImportBirthdays` (inserted/skipped/stopped/conflicts theo vị trí, dừng khách đã dừng trên website); `webBirthdayStop` nhận mã dừng đã nhập; `webImportCoupons` kiểm `boundPhone`, coi là điều khoản |
| Test | `src/server/crm/birthday-outbox.test.ts` (12, mới), `scripts/import-birthdays-to-crm.test.ts` (9, mới), `src/server/crm/birthdays.test.ts` (2 ca chỉnh theo hành vi mới) |

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, giao diện, CSS, đường Nhanh.

## Test

Vitest, CRM giả là máy chủ HTTP thật:

- **Nhiều trang outbox**: 450 quà → 3 trang 200/200/50, con trỏ gửi lại nguyên như CRM đưa, mỗi quà gửi một lần và đã
  trao; 700 quà → lượt đầu dừng đúng 500 lần thử (`OUTBOX more next run`), lượt sau gửi nốt, không quà nào hai lần; con
  trỏ không đổi → không lặp vô hạn.
- **Quà lỗi báo đúng một lần**: quà lỗi đứng đầu không chặn quà mới (quà mới đã trao trong cùng lượt); báo một lần, CRM
  giữ lại thì lượt sau không gửi, không báo; quá `retryAt` → lượt mới gửi lại, báo bằng khóa mới; lượt 3 → CRM không
  liệt kê nữa, website không gửi thêm (3 lần thử); CRM 503 → lượt sau gửi lại **cùng khóa**, CRM đếm 1, không nhắn lại;
  CRM ghi rồi mất câu trả lời → cùng khóa nhận câu trả lời cũ, quà quay lại → lượt 2 với khóa mới, đếm 2; không có kênh
  gửi (`off`) cũng là không tới; gửi dở (`sending`) không bao giờ báo; Zalo đã gửi + email kẹt `sending` → vẫn đánh đã trao, không báo; 404 → bỏ chờ;
  `given: true` → ngừng, kênh lỗi không mở lại; khóa lượt sau theo số CRM đếm.
- **boundPhone**: xuất kèm SĐT được tặng (không tên); nhập gửi `boundPhone`, cùng mã khác SĐT → `conflicts`, mã có sẵn
  giữ SĐT cũ; SĐT sai hoặc thiếu `boundPhone` bị chặn trước khi gửi; cùng mã, SĐT dạng `+84…` → skipped (CRM so đã chuẩn hóa).
- **Nhập hồ sơ**: dựng mục giữ mã dừng, `savedAt`, `stoppedAt`, `legacyDelivered`; «Không, cảm ơn» đếm riêng; dòng sai
  bị loại theo vị trí (gồm `0012345678`, SĐT có dấu cách/chấm/gạch vẫn nhận; cùng SĐT sau chuẩn hóa (`0…`/`84…`) → dòng thứ hai bị loại; email `a..b@` → không gửi email, `mail: false`); chạy khô không gửi gì; `--apply` 501 → lô 500 + 1, hai khóa `bimp-<băm>`; chạy lại → skipped 501;
  mã dừng nhập dùng được ở `webBirthdayStop`; hồ sơ CRM có mã khác → conflict theo vị trí, website đã dừng → CRM dừng;
  khách đã đăng ký qua form sau khi chuyển (mã CRM) → conflict, vẫn dừng; hàm gọi CRM riêng của script
  (`crmPostBirthdays`): trả lời, header khóa, `Retry-After` 2 → 2000 ms, CRM ngừng → status 0, từ chối chỉ mang mã lỗi
  (không mang thân có SĐT); bận → cùng khóa; từ chối → dừng với mã lỗi; đọc từ bản sao, thư mục dữ liệu không có tệp mới; chạy lệnh thật
  (`node scripts/import-birthdays-to-crm.ts --data-dir …`) mặc định khô, không gọi CRM, không in SĐT/tên/email/khóa;
  `--apply` thiếu cài đặt → từ chối.
- **Dữ liệu cá nhân không vào log**: test outbox quét mọi `console.*` và báo cáo lượt (không SĐT hai dạng, tên, email,
  mã dừng); test script quét dòng in.

Kiểm đột biến (sửa tạm, chạy test của phần đó, trả lại): **12/12 bị bắt** — bỏ `cursor`; khóa báo lỗi theo giờ thay vì
lượt; bỏ kiểm `replayed`; không đặt lại kênh sau khi báo; bỏ chặn `sending`; bỏ chặn con trỏ không đổi; bỏ trần
`GIFTS_PER_RUN`; `mail` không cần email; bỏ `stoppedAt`; chạy khô vẫn gửi; vị trí xung đột không cộng lô; bỏ kiểm
`boundPhone`. Sau review lượt 1, thêm **5/5 bị bắt**: chặn `sending` cả khi đã có kênh `sent`; mở lại kênh khi CRM nói
`given`; bỏ trần theo từng quà; lấy số lượt tự đếm thay số CRM; `boundPhone` không bắt buộc.

## Bằng chứng

```
$ npm run crm:contract && node scripts/crm-contract.mjs --check   → crm-contract --check: ok   (commit a02ede6)
$ npx vitest run   (trước commit a02ede6)                         → Test Files 98 passed, Tests 885 passed
$ npx vitest run scripts/import-birthdays-to-crm.test.ts src/server/crm/birthday-outbox.test.ts src/server/crm/birthdays.test.ts
                                                                  → Tests 40 passed (40)   (sau sửa review lượt 1)
$ npm run typecheck                                               → tsc --noEmit, không lỗi
$ npm run lint                                                    → Checked 442 files in 60ms. No fixes applied.
$ npm test                                                        → crm-contract --check: ok; Test Files 100 passed (100); Tests 906 passed (906)   (sau sửa review lượt 1)
```

## Quyết định thay chủ shop

1. **Một lượt gửi quà**: trang 200, tối đa 10 trang, dừng ngay khi đã thử gửi 500 quà (giữ trần 500 của Task 213 vì lượt giữ
   khóa `gifts` 10 phút); phần còn lại lượt sau (quà đã trao/đã báo lỗi rời outbox nên lượt sau đi tiếp). Không lưu con
   trỏ giữa các lượt (mỗi lượt đọc từ đầu: đơn giản, CRM là nơi quyết quà nào còn cần gửi).
2. **Khi nào báo quà lỗi**: khi trong lượt không kênh nào `sent` và không kênh nào `sending`, kể cả khi website không
   cài kênh (`off`) hay khách không có kênh dùng được — từ góc khách là chưa nhận quà. Hệ quả: website tắt Zalo và email
   thì sau 3 lượt (khoảng 12 giờ) quà chuyển sang «Cần nhắn» cho nhân viên. Gửi dở (`sending`, có thể khách đã nhận) không
   báo, không trao: chờ nhân viên như Task 213.
3. **Khóa chống trùng** `sha256("gift-failed:<mã>:<lượt>")`, lượt = số lần CRM đã đếm + 1: gửi lại sau mất câu trả lời
   không đếm hai lần; lượt mới (sau `retryAt`) đếm tiếp; số lượt lấy theo số CRM trả (`failures`). CRM giữ khóa chống trùng 72 giờ
   (`KeepFor`), lâu hơn 6 giờ chờ, nên lần gửi lại sau mất câu trả lời luôn nhận câu trả lời cũ.
4. **Lượt mới gửi lại kênh lỗi** (đảo hành vi Task 213 «kênh lỗi không thử lại»): đúng thiết kế CRM 491 (lỗi 1, 2 → quay
   lại sau 6 giờ); kênh đã `sent` không bao giờ gửi lại.
5. **Lệnh nhập hồ sơ** là script riêng `scripts/import-birthdays-to-crm.ts` đọc thẳng `birthday.sqlite` (bản sao), không
   đi qua `data.json` của Task 466 (bản đó chỉ có `stopTokenSha256`, còn `webImportBirthdays` cần mã dừng gốc để link cũ
   chạy). `mail` không email hợp lệ → gửi `mail: false` (giữ Zalo) thay vì bỏ cả hồ sơ; dòng CRM sẽ từ chối (SĐT, ngày
   sai, mã dừng sai mẫu) bị loại ở website và ghi vị trí, để một dòng hỏng không làm hỏng cả lô 500.
6. **Mã sinh nhật còn hạn gắn SĐT** (giải quyết quyết định 11 của Task 213): xuất kèm `boundPhone`, nhập **bắt buộc**
   `boundPhone` (tệp xuất trước thay đổi này bị từ chối: nhập nhầm thì mã không gắn SĐT, CRM giữ nguyên, không sửa lại
   được); tệp xuất vì thế có SĐT — ghi chú đầu script: để ngoài repo, xóa sau khi nhập.

## Bước của sổ tay đêm mở (cần OK chủ shop lúc đó)

Website không có RUNBOOK riêng; ghi ở đây để Task 221/222 chép vào sổ tay đêm mở. Chạy trên bản sao dữ liệu hoặc khi
website đã dừng ghi (đổi `COMMERCE_SOURCE=crm` trước, để đăng ký mới đi thẳng CRM):

1. `node scripts/import-birthdays-to-crm.ts --data-dir <thư mục dữ liệu> [--nhanh-dir <thư mục nhanh.sqlite>]` (khô):
   đọc số «to send», «stopped», «declined left out», «refused here», danh sách «Left out: row N».
2. Chủ shop OK → `CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/import-birthdays-to-crm.ts --apply …`; ghi lại Inserted,
   Skipped, Stopped, Conflicts (vị trí dòng). Chạy lại được (đã nhập → Skipped).
3. `node scripts/export-birthday-codes.ts --data-dir … > <ngoài repo>/birthday-codes.json`, rồi
   `node scripts/import-birthday-codes-to-crm.ts --dry-run <tệp>`, chủ shop OK → `--apply`; xóa tệp sau khi nhập.
4. Bật lượt quà CRM (mặc định tắt bên CRM) chỉ sau bước 1–3.

## Việc phát hiện thêm

1. `scripts/export-admin-data-for-crm.ts` (Task 466) xuất hồ sơ sinh nhật với `stopTokenSha256`, còn CRM 491 nhập bằng
   mã dừng gốc qua `webImportBirthdays`. Task 467 (lệnh nhập của CRM) không nên nhập lại phần sinh nhật từ `data.json`
   nếu đêm mở đã chạy `import-birthdays-to-crm.ts` (nếu không, hai nguồn cùng ghi hồ sơ; lần thứ hai sẽ thành conflict
   hoặc skipped tùy CRM). Cần điều phối chốt một đường.
2. Lời giao việc nhắc RUNBOOK, nhưng `apps/storefront-crm` không có tệp RUNBOOK; bước đêm mở ghi ở mục trên.
3. Mã dừng của khách đăng ký **sau** khi chuyển (đã đi `webRegisterBirthday`) là mã CRM; dòng `birthdays` cục bộ của họ
   mang mã website khác → khi nhập sẽ thành conflict (CRM giữ hồ sơ của nó, đúng). Số conflict ở đêm mở ≈ số đăng ký
   giữa lúc đổi nguồn và lúc nhập.
4. `lastRun` của lượt quà thêm `reportedFailed`; trang admin website không hiện trường này (admin không dùng ở chế độ crm).

## E2E viết sẵn, chưa chạy

(không có) Không đổi giao diện và không chạm giỏ, giá, đơn; các ca đều là việc nền/script, đã phủ bằng vitest với CRM
giả. Lúc đóng mốc, bộ e2e với CRM thật (Task 218, `playwright.crm.config.ts`) không cần thêm spec cho task này.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, hợp đồng, mã CRM thật `birthday_list.go`,
`birthday_import.go`, `handlers_web_birthdays.go`, `idempotency.go`, `webbatches.go`, `phone.go`; chạy tsc, vitest).

**Lượt 1 — KẾT LUẬN: CHƯA ĐẠT**:
1. [phải sửa] Zalo `sent` + email kẹt `sending` → không bao giờ đánh đã trao (hồi quy, nhân viên có thể nhắn tay lần
   hai) → **đã sửa** (chỉ chặn khi chưa kênh nào `sent`), test.
2. [nên sửa] `boundPhone` tùy chọn ở script nhập mã → tệp cũ nhập thành mã ai cũng dùng → **đã sửa** (bắt buộc), test.
3. [nên sửa] Lọc SĐT/email lỏng hơn CRM → một dòng làm hỏng cả lô → **đã sửa** (luật `NormalizePhone`, dot-atom), test.
4. [nên sửa] `crmPostBirthdays` chưa có test → **đã thêm**.
5–9. [ghi chú] số lượt theo CRM, không mở kênh khi `given`, trần kiểm từng quà, QĐ3 theo 72 giờ, tên test 404, CRM giả
   chuẩn hóa SĐT và hồ sơ đăng ký qua form → **đã sửa cả**, có test.

**Lượt 2 — KẾT LUẬN: ĐẠT** (tsc sạch, vitest 40/40): chín điểm sửa đúng, không lỗi mới. Ghi chú: hai dòng cùng SĐT sau
chuẩn hóa → **đã sửa** sau lượt 2 (loại dòng thứ hai, test); test «khóa lượt sau theo số CRM» chỉ kiểm số lưu lại.
