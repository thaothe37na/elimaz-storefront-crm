# Task 535 — Hạn tổng cho gửi lại khi CRM bận (resendWhileBusy)

Mục tiêu: một cú bấm hủy đơn/hỗ trợ không kéo quá ~8 s khi CRM trả 409 request_in_progress (trước: tới ~25 s).
Ảnh hưởng: `src/server/crm/busy.ts` (thêm `BUSY_TOTAL_BUDGET_MS = 8000`, tham số `now`). Không đổi giao diện, không đổi khóa idempotency.
Hành vi: không chờ nếu chờ + đã trôi qua vượt 8 s; lần gửi lại chạy quá hạn bị bỏ (khóa giữ nguyên) → trả đáp án «bận» cuối → caller báo «thử lại sau».
Test: busy.test.ts +2 ca (đồng hồ giả tính ngân sách; hẹn giờ giả bỏ lần gửi treo).
Bằng chứng: `npx vitest run src/server/crm` 18 file / 384 pass; typecheck, lint xanh.
Quyết định thay chủ shop: hạn 8 s theo điều phối; lần gửi treo bị bỏ (không hủy request nền).
Việc phát hiện thêm: không.
E2E viết sẵn, chưa chạy: không có.
Reviewer (general-purpose): ĐẠT. Tính ngân sách đúng, không unhandled rejection, khóa giữ nguyên, không log. Đã sửa rò hẹn giờ bằng try/finally. Lần gửi đầu không bị giới hạn bởi hạn này (dựa timeout của client CRM).
