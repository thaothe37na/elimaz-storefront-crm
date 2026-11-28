# Task 534 — CRM contract sync (524, 528…) and 409 request_in_progress for cancel and support requests

## Mục tiêu
1. `npm run crm:contract` against the current CRM main so `crm-contract --check` (first step of `npm test`) is green again.
2. Cancel order and support requests treat 409 `request_in_progress` like the flash buy / order create (Task 533):
   wait Retry-After (1 s default), send the same request again with the same Idempotency-Key, a few times, only then «try later» (503).
3. Order create: pin the two cases Retry-After > 2 s and 409 twice.

## Ảnh hưởng
- `contracts/crm-openapi.yaml`, `src/server/crm/contracts.gen.ts`: regenerated. Only change: enum value `exchange_credit_pending` in the error codes; no type used by the website changed, typecheck unchanged.
- New `src/server/crm/busy.ts` (`resendWhileBusy`: up to 3 resends, waits Retry-After, no wait when Retry-After > 3 s; only 409 request_in_progress, never 503/429/other).
- `orders.ts` `cancelOrder` (used by the order page cancel and by the support cancel form) and `support.ts` `createRequest`, `replyRequest`, `withdrawRequest`, `uploadRequestFile` go through it. Same key every send. Nothing is logged. No UI change (no mockup needed). Order create code unchanged (it already waits once when Retry-After ≤ 2 s, otherwise the queue resends under the same key).

## Test
- `busy.test.ts` (4): waits between sends, cap of resends, no wait above 3 s, other answers untouched.
- `orders.test.ts`: order create Retry-After 3 s → one send, PROCESSING, queue resends same key → ACCEPTED; 409 twice → 2 sends, PROCESSING, queue finishes, one key, one order; cancel 409 then ok (same key); cancel Retry-After 5 s → one send, 503.
- `support.test.ts`: cancel form 409 then ok (same key); 409 on every send → 4 sends, one key, 503, same form later lands.

## Bằng chứng
- `node scripts/crm-contract.mjs` → wrote contracts/crm-openapi.yaml + contracts.gen.ts (2 files, +2/−1).
- `npx vitest run busy orders support` → 3 files, 75 passed.
- `npm run typecheck` clean; `npm run lint` clean ("Checked 458 files, no fixes").
- `npm test` ×2 → crm-contract check OK, 105 files, 979 passed. One earlier run had 1 failure in a quote guessing-codes test (time-based, unrelated, not reproduced in 3 runs).

## Quyết định thay chủ shop
- Resend cap 3 and max wait 3 s per wait (shopper is waiting on the click); above that answer «try later» at once. Reversible: two constants in `busy.ts`.
- Applied to all CRM writes of the support service (create, reply, withdraw, photo upload), not just cancel; same key each time so safe.
- Order create code left as is (queue already resends under the same key); only tests added.

## Việc phát hiện thêm
- Flaky quote test (see above, quote guessing codes): worth a look when closing the milestone.

## E2E viết sẵn, chưa chạy
- None (unit/integration only; no e2e run per owner rule 24/11).

## Reviewer
Reviewer (agent general-purpose, đọc git diff --cached + tệp task): **ĐẠT**, không phát hiện chặn.
- Thấp 1 (đã sửa): ca «mọi lần gửi đều 409» chờ thật 3 s, nay có timeout 20 s.
- Thấp 2 (ghi nhận, không chặn): tổng thời gian một cú bấm tối đa ~25 s trong trường hợp xấu nhất (4 lần gửi × timeout 4 s + 3 lần chờ ≤ 3 s); khóa không đổi nên an toàn, chỉ là khách thấy lỗi cứng nếu máy chủ cắt sớm. Có thể thêm hạn tổng 8–10 s sau nếu cần.
- Sạch: chỉ gửi lại với 409 request_in_progress, cùng khóa/body, không log dữ liệu cá nhân, khóa CRM không ra khỏi máy chủ, hợp đồng chỉ thêm một giá trị enum.
