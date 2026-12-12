# Task 523 — Câu báo riêng cho mã giảm 0đ (zero_discount) và số đo lẻ 72,5

## Mục tiêu
1. CRM Task 433: lý do `zero_discount` → «Mã không giảm được cho đơn này.» (trước đây rơi vào câu chung «không đúng hoặc không còn áp dụng»).
2. CRM Task 517: `measureCm` số lẻ (72.5) hiện «72,5 cm».

## Ảnh hưởng
- `couponErrorOf` (src/server/crm/orders.ts): thêm `zero_discount` → `NO_DISCOUNT`.
- Bảng câu báo chuyển từ Checkout.tsx sang `src/features/commerce/coupon-messages.ts` (để test được), thêm `NO_DISCOUNT`. Chỉ đổi chữ, không đổi giao diện/bố cục (không cần mockup). Giỏ hàng không có ô mã riêng: mã chỉ nhập ở thanh toán.
- Số đo: `measureText` đã dùng `toLocaleString("vi-VN")` nên đúng sẵn; không sửa mã, chỉ thêm test.
- Đường Nhanh không đổi (Nhanh không có lý do này).

## Test
tests/coupon-messages.test.ts (mới), orders.test.ts (zero_discount→NO_DISCOUNT), tests/measure.test.ts (72,5; 0,5; 1.000), mapping.test.ts (CRM 72.5 → «Dài 72,5 cm · Cao 0,5 cm»).

## Bằng chứng
- vitest 4 tệp liên quan: 85 passed. `npm run typecheck`, `npm run lint` sạch. `npm test` cả bộ: 104 files, 966 passed.

## Quyết định thay chủ shop
- Câu chữ đúng như CRM Task 433 yêu cầu («Mã không giảm được cho đơn này.»), thêm dấu chấm cuối như các câu khác.
- Không sửa measureText vì đã đúng.

## Việc phát hiện thêm
- `biome check --write` trên thư mục rộng làm đổi định dạng tệp khác; đã hoàn lại, chỉ stage tệp của task.

## E2E viết sẵn, chưa chạy
Không có (đổi chữ; có test đơn vị).

## Reviewer
Xem cuối tệp.

### Kết luận reviewer (general-purpose, 28/11): ĐẠT
Không có mục bắt buộc sửa. Đã sửa ghi chú: comment trong orders.ts trỏ đúng tệp mới. Lưu ý: mã giảm 0đ không còn bị tính vào luật chống đoán mã (chỉ NOT_FOUND bị đếm), hợp lý vì mã đúng. Import trong mapping.test.ts bị biome đổi thứ tự (vô hại).
