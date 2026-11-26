# Task 213c: website đếm mục nhập sinh nhật bị CRM từ chối (CRM 510)

Làn WEBSITE của M5, nhánh `crm/m5`, worktree `apps/storefront-crm`. Phía website của CRM Task 510 (`apps/crm` main
`c3dd185f`, chỉ đọc: `apps/crm/docs/tasks/task-510.md`, `internal/modules/customer/birthday_import.go`,
`openapi/openapi.yaml`). Kế hoạch `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` không có mục riêng
«Task 213c»: phạm vi lấy từ lời giao việc của điều phối M5 (đêm 27/11), Global Constraints, Phần F; nối tiếp
`docs/tasks/task-213b.md`.

## Mục tiêu

1. Đồng bộ hợp đồng CRM Task 510 vào client website, không đổi hành vi (commit riêng `dcbac65`):
   `WebBirthdayImportReport.rejected` (bắt buộc, mảng `{index, reason}`, reason `stop_token_taken`), `conflicts` hẹp
   lại (chỉ còn «khách đã có hồ sơ khác mã»).
2. `scripts/import-birthdays-to-crm.ts` (Task 213b) đọc `rejected`, đếm theo lý do, in vị trí dòng (không SĐT, tên,
   email, mã dừng); `--apply` có mục bị từ chối → thoát mã 3 (khác mã 1 «lỗi, chạy lại»).

Không đổi giao diện shopper (không cần mockup). Đường Nhanh không đổi (script chạy tay, chỉ ở đêm mở).

## Ảnh hưởng

| Tệp | Việc |
|---|---|
| `contracts/crm-openapi.yaml`, `src/server/crm/contracts.gen.ts` | Sinh lại bằng `npm run crm:contract` (commit `dcbac65`) |
| `tests/support/fake-crm.ts` | `dcbac65`: báo cáo nhập có `rejected: []` (chỉ để qua kiểu). Commit sau: như CRM 510 — SĐT chưa có hồ sơ mà mã dừng thuộc hồ sơ khách khác (nhập hay đăng ký qua form) → `rejected {index, stop_token_taken}`, không ghi gì, không dừng hồ sơ chủ mã; SĐT đã có hồ sơ → skipped/conflict như cũ, dù ai giữ mã |
| `scripts/import-birthdays-to-crm.ts` | `BirthdayImportReport.rejected: {at, reason}[]` (vị trí từ 1 trong danh sách mục, cộng theo lô); dòng mỗi lô thêm `Rejected N`; dòng tổng thêm `Rejected N (stop_token_taken K: rows …)` (dòng đánh số như «Left out»); `rejectedByReason` (mới); `crmPostBirthdays` đọc `rejected` (CRM trước 510 không gửi → rỗng; lý do lạ → `unknown`, vì lý do được in; `index` ngoài lô bị bỏ); có mục bị từ chối → các lô khác vẫn gửi, cuối cùng in ra stderr số mục và `process.exitCode = 3` (cùng cách báo như lỗi hiện có, mã riêng) |
| `scripts/import-birthdays-to-crm.test.ts` | 5 ca mới, 2 ca cũ chỉnh (kết quả có `rejected: []`) |

Không chạm: `apps/storefront`, `apps/admin`, `apps/crm`, giao diện, CSS, đường Nhanh, `src/`.

## Test

Vitest, CRM giả là máy chủ HTTP thật (`scripts/import-birthdays-to-crm.test.ts`, khối «profiles the CRM rejects»):

- Mã dừng thuộc khách khác (một do nhập, một do đăng ký qua form) → `rejected` đúng vị trí qua nhiều lô (lô 2 mục, có
  dòng «Không, cảm ơn» xen giữa), không ghi hồ sơ, không vào `conflicts`, hồ sơ chủ mã không bị dừng; dòng log mỗi lô;
  `rejectedByReason` → `stop_token_taken 2: rows 2, 4`; chạy lại → skipped 3, vẫn rejected 2 mục đó.
- SĐT đã có hồ sơ → conflict (không phải rejected) dù mã thuộc người khác; cùng lô, mục khác bị rejected.
- `crmPostBirthdays`: đọc `rejected`; lý do lạ (`"0909 Lan <b>"`) → `unknown`; `index` âm hay ngoài lô → bỏ; CRM không
  gửi `rejected` → `[]`.
- `rejectedByReason`: rỗng, nhóm theo lý do, số ít/nhiều, ánh xạ vị trí mục → dòng.
- Lệnh thật `node scripts/import-birthdays-to-crm.ts --apply --data-dir …` (chạy bất đồng bộ để CRM giả trong cùng
  tiến trình trả lời): có mục bị từ chối → mã thoát 3, stdout `Rejected 1 (stop_token_taken 1: row 2)`, stderr
  `1 profiles rejected by the CRM…`, không SĐT (hai dạng), tên, mã dừng, khóa dịch vụ; hết bị từ chối → thoát 0,
  `Skipped 1`, `Rejected 0`.

Kiểm đột biến (sửa tạm script, chạy test, trả lại): **5/5 bị bắt** — bỏ cộng `rejected`; vị trí không cộng lô; bỏ
`exitCode`; bỏ lọc lý do; không ánh xạ vị trí mục → dòng.

## Bằng chứng

```
$ npm run crm:contract && node scripts/crm-contract.mjs --check   → crm-contract --check: ok   (commit dcbac65)
$ npm run typecheck (trước dcbac65)                                → tsc --noEmit, không lỗi
$ npx vitest run scripts/import-birthdays-to-crm.test.ts           → Tests 14 passed (14)   (cả sau sửa review)
$ npm run typecheck                                               → tsc --noEmit, không lỗi
$ npm run lint                                                    → Checked 442 files in 61ms. No fixes applied.
$ npm test                                                        → crm-contract --check: ok; Test Files 100 passed (100); Tests 911 passed (911)   (sau sửa review)
```

## Quyết định thay chủ shop

1. **Mục bị từ chối không dừng cả lệnh giữa chừng**: các lô còn lại vẫn gửi (CRM đã ghi phần còn lại của lô đó, chạy
   lại thì skipped), cuối lệnh in số và vị trí theo lý do rồi thoát **mã 3** (mã 1 vẫn là «lỗi, chạy lại», mã 2 sai cú
   pháp). Vì sao: một mã dừng trùng không nên chặn hàng trăm hồ sơ hợp lệ; mã thoát khác 0 vẫn buộc người chạy nhìn vào,
   mã riêng để không nhầm với lô chưa vào. Đảo ngược dễ: đổi thành `throw` sau lô đầu có từ chối.
2. **Không tự xử lý mục bị từ chối** (không đổi mã dừng, không nhập lại): mục đó cần người xem — thường là khách đổi
   SĐT, hay hai dòng cùng mã do sao chép tay. Ghi lại dòng «Rejected», báo chủ shop; khách đó đăng ký lại qua form nếu
   cần (bước sổ tay ở mục dưới).
3. **Lý do lạ in là `unknown`** (chỉ in mã dạng `[a-z_]`), để CRM sau này thêm lý do không làm lộ gì ra log.

## Bước của sổ tay đêm mở

Bổ sung cho bước 2 của `docs/tasks/task-213b.md` (`task-213b.md` không sửa; Task 221/222 chép vào sổ tay): sau
`--apply`, ghi thêm `Rejected N (lý do: rows …)`.

- Mã thoát **3**: có mục bị từ chối, phần còn lại đã nhập — chạy lại không cứu được các dòng đó; báo chủ shop.
- Mã thoát **1**: lỗi (lô chưa vào, thiếu cài đặt…) — đọc stderr, chạy lại (đã nhập → skipped). Các dòng bị từ chối của
  lô trước lúc lỗi chỉ còn số đếm trong log từng lô; lần chạy lại in lại đủ vị trí.

## Việc phát hiện thêm

(không có)

## E2E viết sẵn, chưa chạy

(không có) Script chạy tay, không đổi giao diện, không chạm giỏ, giá, đơn; đã phủ bằng vitest với CRM giả.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, `dcbac65`, `task-213b.md`, mã CRM thật `birthday_import.go`,
`task-510.md`, schema openapi; chạy vitest, tsc).

**Lượt 1 — KẾT LUẬN: ĐẠT**, không có điểm phải sửa. Đã sửa cả các điểm nên sửa và ghi chú:
1. [nên sửa] Sổ tay ghi «mã thoát 1 = có mục bị từ chối», trong khi lỗi thật cũng thoát 1 → **đã sửa**: bị từ chối thoát
   mã 3, sổ tay tách nghĩa mã 3 và mã 1, có test.
2. [nên sửa] Chưa có ca «SĐT đã có hồ sơ, mã thuộc khách thứ ba» → **đã thêm** (`conflicts: [2]`). Đảo thứ tự kiểm
   owner/had trong CRM giả thì 4 test hỏng.
3. [ghi chú] `index` ngoài lô → **đã sửa**: bỏ index âm hoặc ngoài lô, có test, đột biến bị bắt. Lô sau lỗi làm mất vị
   trí dòng bị từ chối → đã ghi vào sổ tay. Chú thích test sai, câu chữ về `task-213b.md` → **đã sửa**.
4. [ghi chú, có từ trước, không sửa] Hồ sơ đăng ký qua form mà cùng mã: CRM giả trả conflict, CRM thật trả skipped.
   Ngoài thực tế không xảy ra, vì mã form do CRM sinh.

**Lượt 2 — KẾT LUẬN: ĐẠT** (vitest 14/14, tsc sạch): các điểm trên đã sửa đúng, không có lỗi mới.
