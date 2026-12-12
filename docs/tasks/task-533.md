# Task 533 — 409 request_in_progress của lượt mua flash và đặt đơn = «đang xử lý, thử lại»

## Mục tiêu
Khi CRM ngừng giữa lúc xử lý, khóa Idempotency-Key bị giữ 60 s nên lượt gửi lại nhận 409 `request_in_progress`
(CRM Task 529). Website phải coi đó là «đang xử lý», chờ theo Retry-After (nếu có), gửi lại CÙNG khóa, không báo lỗi cho khách.

## Ảnh hưởng
Không đổi mã nguồn chạy: kiểm cho thấy đã đúng sẵn.
- `src/server/crm/errors.ts` `classifyFailure`: 409 + `request_in_progress` → `kind: "retry"` (Retry-After hoặc 1 s); 409 khác (out_of_stock) vẫn là final.
- Flash: `flash.ts` → `busy` + `retryAfterMs` (kẹp 0,5–10 s), trình duyệt (`features/flash/client.ts`) chờ rồi gửi lại cùng khóa, tối đa 5 lần.
- Đặt đơn: `orders.ts` → `later`; `service.ts` giữ `submittedVia: sync`, chờ rồi gửi lại cùng khóa/externalRef; khách không thấy lỗi.
- Không đổi giao diện, không đụng apps/storefront, apps/admin.

## Test (chỉ thêm test, vitest + CRM giả HTTP thật)
- `flash.test.ts`: 409 ×2 (Retry-After 2) → `busy 2000`, `busy 2000`, rồi `bought`; 1 khóa, X-Attempt 1→3, 1 suất giữ.
- `flash.test.ts`: 409 không Retry-After → `busy 1000`, lần sau `bought`.
- `orders.test.ts`: lượt gửi đầu của khách nhận 409 → checkout chờ và gửi lại cùng Idempotency-Key + externalRef → ACCEPTED, 1 đơn, không cảnh báo.
- Đã có sẵn: client.test (409 → retry, out_of_stock → final), orders.test (recoverStuck giữ sync), bảng ánh xạ orders.test.

## Bằng chứng
- `npx vitest run src/server/crm/flash.test.ts orders.test.ts client.test.ts` → 107/107 qua (sau khi thêm).
- `npm run typecheck` sạch; `npm run lint` sạch (456 tệp).
- Cả bộ vitest: 968/969; ca lỗi là timeout do tải khi chạy song song (export-admin-data, rate-limit) — chạy riêng `scripts` + `tests/http.test.ts` không song song: 77/77 qua — và `crm-contract --check` (xem dưới).

## Quyết định thay chủ shop
- Không sửa mã vì đã đúng; chỉ khóa hành vi bằng test (dễ đảo ngược, an toàn).

## Việc phát hiện thêm
- `node scripts/crm-contract.mjs --check` đỏ (có sẵn, không do task này): CRM main đã có thêm Task 524/528 sau lần đồng bộ hợp đồng 5c23582. Cần một lượt `npm run crm:contract` riêng (đồng bộ, không đổi hành vi); `npm test` dừng ở bước này nên phải chạy vitest trực tiếp.

## E2E viết sẵn, chưa chạy
Không có (không đổi giao diện; không chạy Playwright).

## Reviewer
Reviewer (agent general-purpose, đọc git diff --cached + mã): **ĐẠT**. Xác nhận mã đã đúng cho lượt mua flash (busy + cùng khóa, X-Attempt tăng), đặt đơn (later, giữ sync, cùng khóa, không đơn trùng), feedback/sinh nhật (xếp hàng cùng khóa); log không có SĐT/khóa. Không có lỗi tính đúng.
Ghi nhận ngoài phạm vi task (đề bài chỉ nêu flash + đặt đơn), không sửa:
- Hủy đơn và yêu cầu hỗ trợ (tạo/trả lời/rút/ảnh): 409 request_in_progress ra «thử lại sau» 503, không chờ Retry-After trong yêu cầu; khóa client ổn định nên gửi lại là cùng khóa. Có thể thêm chờ ngắn nếu chủ shop muốn.
- Flash: sau 5 lần busy trình duyệt hiện «failed» (thiết kế FS11); quá CRM_MAX_ATTEMPT mới đổi khóa.
- Chưa có test Retry-After > 2 s hoặc 409 hai lần cho đặt đơn (đơn vẫn PROCESSING, cùng khóa).
