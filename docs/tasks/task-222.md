# Task 222 (M5-39) — Pha thu hẹp: gỡ adapter Nhanh khỏi website (nhánh crm/remove-nhanh)

## Mục tiêu
Gỡ toàn bộ đường Nhanh khỏi website; COMMERCE_SOURCE chỉ còn crm | fixture. Nhánh riêng từ crm/m5 (c720a46), không merge, không deploy (chỉ đêm mở M7, OK riêng).

## Ảnh hưởng
- Xóa: src/server/nhanh/** (16 tệp), src/app/integrations/nhanh/** (oauth, webhook), src/server/catalog/nhanh-projection.ts, scripts/nhanh-mock.mjs, scripts/nhanh-readonly-verify.mjs.
- service.ts: bỏ openNhanh, checkoutNhanh/createNhanhOrder/sendNhanh/recoverNhanh, dry run, khóa tồn, toNhanhOrder, campaignNote, nhánh phí ship Nhanh; biến nguồn sống đổi tên `live` (chỉ CRM). Hành vi crm mode giữ nguyên.
- settings.ts: COMMERCE_SOURCE crm|fixture; trống/sai/"nhanh" → fixture (+ problem), live từ chối fixture (FIXTURE_NOT_ALLOWED). COMMERCE_MODE không còn đọc (health, admin, promotions, birthday dùng commerceMode()).
- Kiểu dùng chung chuyển sang commerce/source.ts, catalog/variant-axes.ts. Đơn cũ giữ source "nhanh": features/checkout/legacy-source.ts (chỉ đọc).
- Sinh nhật: bỏ nhanhIssuer, vòng "đánh dấu đã dùng ở Nhanh", cột nhanh_used (bảng mới); deliveredPhones chỉ đọc trạng thái của chính đơn + CRM feed.
- Admin website: "Kết nối Nhanh" → "Nguồn dữ liệu" (trạng thái CRM, không lộ khóa/URL); bỏ "Đơn chạy thử"; dry-run-orders trả []. Chỉ giao diện nhân viên.
- Env: bỏ NHANH_* (Dockerfile NHANH_DATA_DIR, .env.example); ngưỡng freeship chỉ SITE_FREE_SHIP_THRESHOLD. Chú thích nhắc Nhanh trong src đổi lời.
- scripts/legacy-delivered.ts: bản deliveredPhones cũ (đọc nhanh.sqlite) cho script đêm mở export-admin-data-for-crm / import-birthdays-to-crm.

## Test
- tests/no-nhanh.test.ts (Step 1): quét src/ + Dockerfile, compose, next.config: đỏ 817 dòng trước khi gỡ, xanh sau. Cho phép: legacy-redirect(.test), legacy-source.ts, từ tiếng Việt "nhanh", "Giao Hàng Nhanh".
- Mới: admin crm status (không lộ khóa), contracts nhận source cũ, settings bỏ COMMERCE_MODE/"nhanh", validateConfig từ chối mode cũ, freeship không đọc biến cũ, scripts/legacy-delivered.test.ts.
- Test chỉ dành cho Nhanh đã xóa (lý do: mã được test không còn): cả tệp nhanh-adapter(24), nhanh-alerts(5), nhanh-commerce(50), nhanh-naming(1), nhanh-oauth(6), nhanh-orders(7), nhanh-record(9), nhanh-webhook-route(1), read-cache(5), carrier-pick(4), product-origin(3), product-brand(3); một phần: commerce (toNhanhOrder ×4, mapProduct), campaign-pricing-commerce (ghi chú đơn Nhanh), shipping-checkout, promotions-commerce, invoice-sort (map sang order/add Nhanh), promotions (mapNhanhCoupon/PriceList ×3), coupon-ledger (mapNhanhCoupon), catalog-display (projection ×3), delivery-estimate (deliveryTimes ×3), departments (ngày tạo Nhanh), sales-and-filters (unitsSold ×3), specs (specsOf ×2), birthday (nhanhIssuer ×2; ca projection chuyển sang scripts). Danh sách đầy đủ theo tên: so `vitest list` crm/m5 vs nhánh (177 dòng khác, gồm cả đổi tên).
- crm-id-map.test: tự dựng nhanh.sqlite; slug cũ và productCode ghim theo giá trị crm/m5 (đã chạy đối chiếu trên bản crm/m5 tạm).

## Bằng chứng
- `npm run typecheck` sạch; `npm run lint`: Checked 429 files, no fixes; `npm test`: 94 files, 825 passed (crm/m5: 966; giảm do test Nhanh đã xóa). Chạy lại 28/11 sau khi kiểm stage: typecheck sạch, lint 429 tệp no fixes, vitest 94 files / 825 passed.

## Quyết định thay chủ shop
- Giá trị lạ/cũ của COMMERCE_SOURCE → fixture (live tự chặn) thay vì đoán crm: an toàn, sai cấu hình là web dừng chứ không hiện hàng thử.
- Giữ "nhanh" ở dữ liệu đơn cũ (đọc lại) và script đêm mở (đọc nhanh.sqlite) — giống miễn trừ crm-id-map.
- Giữ ảnh nvncdn.com trong next.config/CSP (ảnh cũ có thể còn được tham chiếu).
- Admin website đổi chữ/bỏ mục chạy thử: giao diện nhân viên, không cần mockup shopper.
- Tệp task đặt ở worktree (luật phiên) thay vì apps/crm/docs/tasks.

## Việc phát hiện thêm
- scripts/vps/elimaz-monitor.sh (chạy trên máy chủ) còn câu báo "không kết nối được Nhanh": sửa khi lên máy chủ.
- DESIGN.md, docs/release còn nhắc Nhanh (tài liệu lịch sử, không sửa). playwright*.config còn COMMERCE_MODE: "fixture" (không còn tác dụng, mặc định vẫn fixture).
- Đêm mở: env live phải có COMMERCE_SOURCE=crm và SITE_FREE_SHIP_THRESHOLD trước khi deploy nhánh này (thiếu biến freeship → freeship tắt im lặng; cân nhắc thêm cảnh báo ở task sau).

## E2E viết sẵn, chưa chạy
- tests/e2e/admin.spec.ts (tiêu đề "Nguồn dữ liệu", "Dữ liệu thử; chưa nối CRM."). Ba bộ e2e đầy đủ với nguồn CRM: E2E chưa chạy, chạy ở đợt server thử.

## Reviewer
Agent general-purpose (28/11), đọc `git diff --cached` + tệp này, so service.ts với c720a46, chạy tsc + vitest 9 tệp liên quan (71/71). **Kết luận: ĐẠT**, không có lỗi chặn.
- crm mode giữ nguyên: `nhanh` cũ = `crmLive` ở crm, đổi tên `live` không đổi hành vi; nhánh xóa (checkoutNhanh, recoverNhanh, projectOrder, recoverStuck, phí ship Nhanh) chỉ chạy ở mode Nhanh. Flash sale, idempotency, hàng đợi gửi lại, sổ mã, tạm dừng nhận đơn không đổi.
- Cấu hình: trống/"nhanh"/lạ → fixture; validateConfig ném FIXTURE_NOT_ALLOWED (503) trên live — chặn thật. COMMERCE_MODE không đọc.
- Bảo mật: trạng thái admin chỉ mode/kết nối/ghi chú/tên biến thiếu; không lộ khóa/URL; không NEXT_PUBLIC mới; không log dữ liệu cá nhân mới.
- Đơn cũ source "nhanh" đọc được; giao diện shopper chỉ đổi chú thích; test xóa chỉ kiểm mã đã gỡ.
- Quan trọng (rủi ro triển khai, không phải lỗi mã): thiếu SITE_FREE_SHIP_THRESHOLD trên live → freeship tắt im lặng (giỏ và báo giá vẫn khớp, không lệch tiền). Đã ghi ở «Việc phát hiện thêm» là điều kiện trước đêm mở.
- Vặt: chú thích route commerce/v1 còn nhắc COMMERCE_MODE → đã sửa. Vặt: câu problem "COMMERCE_SOURCE is not crm or fixture" chỉ log trong openCrm; health vẫn hiện mode fixture + FIXTURE_NOT_ALLOWED — để nguyên.
- Ghi nhận: danh sách sinh nhật admin website không còn tính đơn Nhanh đã giao (crm mode CRM lo quà; đêm mở dùng scripts/legacy-delivered.ts).
