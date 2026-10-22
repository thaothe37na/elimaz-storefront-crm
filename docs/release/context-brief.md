# ELIMAZ — Context brief để làm tiếp (20/10/2026)

Tổng hợp từ code `apps/storefront`, plan v1.7 (`docs/superpowers/plans/2026-10-19-elimaz-website-first.md`), specs `docs/storefront/01–20`, design (`docs/storefront/design-*`), khảo sát Nhanh (`docs/nhanh-survey`, `docs/crm`). Đây là bản đọc hiểu, không thay spec gốc; khi lệch thì spec gốc thắng.

## 1. Thứ tự thẩm quyền tài liệu

- Plan: v1.7, thực hiện từng task, không tự động dùng subagent, checkbox chưa tích = chưa xong.
- Spec mới nhất thắng: **18** (account thuộc chặng A) · **17** (SQLite) · **19** (Nhanh chỉ đọc + order/add, khách chọn hãng/dịch vụ) · **20** (mật độ UI) · **15** (chặng A–D) · **07** (phạm vi) · **08** (hợp đồng web–CRM) · **09** (nghiệm thu/gate) · **10** (stack) · **11** (khuyến mại) · **12** (map field Nhanh) · **13** (account) · **14** (copy). 05 thắng 02 về bố cục. 01/04/06 là lịch sử.
- Design hiện hành: **prototype `docs/storefront/design-v2/prototype/` + `design-release/manifest.json`** (183 = 181 runtime + 2 template, trong đó 31 account), sau Address8/Focus9/density-review. Figma `lUlmdYCjaYxpdgcCGIjs2e` là snapshot cũ (`PREPARED_NOT_SYNCED`, chỉ 175 trạng thái).
- `docs/crm/specs/core-e2e/10-web-commerce-end-to-end.md` (v0.6, có RLS/prepaid) là tầm nhìn CRM riêng giai đoạn 2, đã bị 15/17/19/QW04 thay cho phần website.
- Ledger trạng thái: `docs/storefront/website-first-screen-coverage.csv` (183 dòng: 85 PARTIAL, 98 NOT_STARTED, 0 DONE). **Đang lag**: packet 08-requests vẫn ghi NOT_STARTED dù đã có lõi support.

## 2. Phạm vi và chặng

- **A (đang làm):** staging localhost, fixture, không gọi CRM/hãng/email/SMS thật, banner "Môi trường thử nghiệm — không tiếp nhận đơn hàng thật", noindex, mã `TEST-`.
- **B:** adapter Nhanh thật — chặn bởi QW02/03/05/07/08/09.
- **C:** pilot SKU/kho giới hạn. **D:** CRM riêng/payment.
- Plan 10 task: T1 nền API · T2 shell · T3 home/discovery/content/SEO · T4 PDP/giỏ · T5 account · T6 checkout · T7 tracking/hậu mãi · T8 nghiệm thu A · T9 Nhanh thật · T10 pilot.
- DoD chặng A: 181 trạng thái có implementation/evidence hoặc lý do gate rõ; SW01–33 (09) + RX01–12 (11) giữ tiêu chí; không nhận đơn thật.

## 3. Hành trình khách (đích)

Home → danh mục/tìm/lọc → PDP chọn màu + size (SKU con, không tự chọn size) → giỏ (SKU/qty local, không giữ tồn) → checkout "Thông tin đặt hàng" một trang (compact3) → địa chỉ 2 cấp v2 (Address8: desktop dropdown tìm kiếm, mobile drawer tỉnh→phường) → server `shipping/fee` → khách chọn hãng/dịch vụ bằng ref server cấp → quote (version, hạn) → "Đặt hàng · tổng" → lưu intent/idempotency/appOrderId → **một** đơn Nhanh status 54, không autoSend, không ghi tiền → ACCEPTED / PROCESSING ("Đang kiểm tra", cùng key) / REJECTED → nhân viên xử lý trong Nhanh → webhook/đọc bù → tracking → yêu cầu hủy/đổi (RECEIVED ≠ chấp nhận). Account tùy chọn, guest vẫn mua được.

## 4. Ràng buộc cứng

1. Không dữ liệu/claim giả: review, đã bán, đang xem, countdown giả, "còn X suất", "bán chạy" không số liệu (dùng "ELIMAZ tuyển chọn"), số đo/chất liệu bịa.
2. Browser không gửi giá/phí/tồn/kho/accountId; tiền là số nguyên VND phía server.
3. Fail-closed: live chưa sẵn sàng → `CRM_UNAVAILABLE`, không fallback fixture; capability chưa Verified → ẩn hành động; nguồn stale → dừng.
4. Idempotency: key/fingerprint/intent lưu trước gọi CRM; mất response → recovery cùng key, không key mới; khác payload → `IDEMPOTENCY_CONFLICT`.
5. Không thanh toán online, không deposit/paid, không `carrier.autoSend`.
6. Phí chưa có → `PENDING_CONFIRMATION`, không hiện 0; 30.000đ không phải chính sách mặc định.
7. Mã đơn + SĐT không cấp quyền xem đơn; đơn gắn customer ID lúc tạo, không gộp theo SĐT/email.
8. Không PII trong URL/localStorage/log.
9. Một kho đủ cả giỏ (thực tế Nhanh chỉ có 1 kho: 228219).
10. Copy (14): bỏ "nàng", không "chị/em", **không thêm "của bạn"**, luồng mua dùng "sản phẩm" (không "thiết kế"), không thuật ngữ backend.
11. UI: 44px chạm, body 16px, AA, reduced motion, không cuộn ngang 320–1440; breakpoints 320/375/390/414/768/1440.
12. Brand: nâu #6B4F3F, hồng #D9C7C1 (không làm chữ nhỏ), ink #222, Playfair (tiêu đề) / Montserrat (UI); hotline/Zalo 0868009696; ảnh SKU thật, thiếu ảnh không mượn ảnh khác.
13. Chính sách có nguồn: freeship từ 500.000đ, đổi 7 ngày từ khi giao thành công (CRM); không chép 30 ngày/bảo hành của đối thủ.

## 5. Nhanh CRM — sự thật đã khảo sát

- Gói POS Pro, businessId 220244, **1 kho** "Elimaz" (228219). Bán chủ yếu qua Facebook live/Messenger/Zalo (14 nguồn đơn), sàn TMĐT chưa kết nối.
- Mã trạng thái và map public (08/K07): 54/55/57 AwaitingConfirmation · 56, 42/40 Preparing · 43 AwaitingPickup · 59 InTransit · 60 Delivered · 61 DeliveryIssue (không phải terminal, 61↔59 lặp) · 63/64 Cancelled · 58 ShipmentCancelled/Review · 68 StockIssue · 71/72/74 Return* · 73/lạ ProcessingReview.
- Thực tế đơn được tạo thẳng ở **56**, spec web chọn **54** → cần đơn thử xác minh.
- Có thể bán = Tồn − Lỗi − Đang giao − Tạm giữ − …; **có mẫu âm (−12)** → coi ≤0 là hết.
- Hãng dùng tài khoản riêng của shop: Viettel 1, **Best 3**, SPX 1; phí báo khách 30.000 cố định (cấu hình Nhanh, không phải chính sách web).
- Không thấy coupon/CTKM có phát sinh; giảm giá là giảm tay trên đơn.
- Website sở hữu: publication, giỏ, quote, intent, order link/projection, account, service request. Nhanh sở hữu: catalog, giá, VAT, tồn, đơn, vận chuyển, COD, khách CRM.
- Câu hỏi mở: QW02 (cấp app/API), QW03 (SKU/giá/ảnh bán web), QW05 (phí/freshness/rate), QW07 (kênh thông báo, khôi phục quyền xem đơn, pháp nhân), QW08 (hãng/tài khoản Best nào), QW09 (người xử lý, COD), QW10 coupon; status 54 vs 56; mã 40/73; bật "chặn theo số có thể bán" chưa.

## 6. Trạng thái code hiện tại

- Test: 48 Vitest PASS, typecheck PASS (kiểm 20/10). Playwright: lần chạy cuối 10:26 pass, chưa rõ phạm vi.
- Checkpoint gần nhất: `checkpoint-02.json` (09:27). Sau đó làm Task 7 support/lookup/upload; progress.md cập nhật 10:10; các sửa 10:19–10:26 (ProductGallery/ProductDetails, ContactActions, auth diagnostics, 2 test support mobile/axe) **chưa ghi vào progress, chưa có checkpoint-03**.
- Task: 1–4 PARTIAL · 5, 6 PARTIAL (luồng lõi đã kiểm) · 7 PARTIAL (lõi support/upload/lookup) · 8 PARTIAL QA · 9, 10 chưa bắt đầu (gated).

## 7. Lệch đã xác nhận giữa code và spec/design

Copy (vi phạm 14):
- `app/san-pham/page.tsx:25` "Tất cả thiết kế" → "Khám phá sản phẩm"; đếm "N thiết kế" → "N sản phẩm".
- `app/gio-hang/page.tsx:11` "Giỏ hàng của bạn"; `Checkout.tsx:491` "Đơn hàng của bạn"; `AccountView.tsx:220` "Tài khoản của bạn"; `app/tim-kiem/page.tsx:23` "Tìm thiết kế của bạn"; `OrderDetails.tsx:68`.
- Giỏ trống: design "Giỏ hàng còn trống" + "Khám phá sản phẩm".

UI so với prototype:
- Home: hero chưa là 3 banner chuyển tay (không autoplay); thiếu ô tìm kiếm dưới header; "Thiết kế mới" thiếu tab danh mục; thiếu "ELIMAZ tuyển chọn"; ô Đồ ngủ thiếu fallback "HOME WEAR"; nav desktop thiếu "Ưu đãi"/"Tra cứu đơn".
- PDP: thứ tự size theo fixture (XL, L, M) thay vì S→XL — cần sort theo thứ tự size; thiếu "Mã sản phẩm", "Chất liệu & bảo quản", disclosure "Hướng dẫn mua hàng và hỗ trợ"; hộp tư vấn thiếu hotline; cần xác nhận sticky CTA.
- Checkout: thiếu tiến trình 01/02/03; `<details>` ghi chú chưa style; placeholder select bị cắt; chưa có ShippingFree dù home hứa freeship ≥500.000đ (fixture luôn tính 30k/45k).
- Catalog: chip danh mục bị cắt; nút liên hệ nổi đè giá card.

Kỹ thuật:
- Mapper `toNhanhOrder` chưa map VAT/discount (12 yêu cầu); `normalizeNhanhProduct` chặn mọi `priceVatMode !== 1`, chưa lấy thuộc tính màu/size/ngừng bán, nhận `available` âm.
- Thiếu `.test-browser-data/`, `test-results/` trong `.gitignore`.
- Mỗi request mở SQLite mới + chạy DDL; upload đọc 5MB trước khi kiểm quyền; bảng `account_order_links` không còn dùng.
- Coverage CSV chưa cập nhật theo tiến độ Task 5–7.

## 8. Việc kế tiếp hợp lý (theo plan)

1. Chạy lại toàn bộ test (unit + e2e + typecheck + lint + build), ghi checkpoint-03, cập nhật progress và coverage CSV.
2. Hoàn thiện Task 7: tracking states, NEEDS_INFO/reply, UI đổi theo dòng/qty, các trạng thái Attachment*/Lookup* (guest recovery vẫn gate theo QW07).
3. Sửa copy theo spec 14 và các lệch UI home/PDP/checkout đối chiếu prototype.
4. Task 3/6: campaign/flash sale theo R04 (giờ server, quote ≤ ends_at), ShippingFree, các state requote/changed.
5. Task 8: nghiệm thu 181 trạng thái, backup/restore, hardening.

## 9. Quyết định 20/10 (plan v1.8)

- Prototype `docs/storefront/design-v2/prototype/` là design đã duyệt; website phải đồng bộ (Task 13).
- Adapter Nhanh làm ngay theo https://developers.nhanh.group/pos/ (Task 9a), không gọi CRM tới khi người dùng bật OpenAPI; không sửa/xóa dữ liệu CRM; Task 9b khi bật, có 1 đơn thử.
- Phí báo khách, freeship 500.000đ, đổi 7 ngày lấy từ cấu hình CRM, không hard-code.
- Pilot hoãn: flash sale, coupon, UI đổi hàng theo dòng, khôi phục quyền xem đơn guest. Giữ Google/Facebook.
- Thêm Task 11 (quản trị tối thiểu), 12 (hạ tầng), 13 (đồng bộ design). Chi tiết: docs/superpowers/plans/2026-10-20-plan-spec-review.md.
