# Chương trình giảm giá website — đề xuất triển khai

## Mục tiêu

Sếp cần giảm % cho một hoặc nhiều sản phẩm, một hoặc nhiều danh mục, hoặc toàn website trong một khoảng thời gian. Giá niêm yết tiếp tục lấy từ Nhanh; website tính giá thực bán và hiển thị giá gốc gạch ngang, giá bán và % giảm. Ngày 26/10/2026 người dùng yêu cầu kết nối admin backend thật và xem cách triển khai chương trình này. Tài liệu này là đề xuất, chưa thay đổi logic giá hoặc campaign trên live.

Tên entity/code: `Campaign` hoặc `DiscountCampaign`; tên giao diện: **Chương trình giảm giá**. Không dùng tên Flash Sale cho toàn bộ chính sách giá: vị trí trưng bày trên trang chủ là nghiệp vụ khác.

## Backend và kết nối hiện tại

- Website khách: https://elimaz.com.
- Backend commerce và admin hiện nằm trong app storefront đang chạy tại cùng origin.
- Admin UI local: http://127.0.0.1:4176; gateway riêng chuyển tiếp đến API admin của https://elimaz.com.
- Gateway không phải một CRM hoặc bộ tính giá mới; không có DB sản phẩm/campaign riêng ở admin UI.
- GET `/api/health` của backend thật trả storage/commerce ok, mode nhanh, stage live. GET admin `/me` trả 401 khi chưa có phiên; đây là kết quả đúng cho kiểm tra không đăng nhập, chưa phải nghiệm thu đầy đủ sau đăng nhập.

## Phương án và lựa chọn đề xuất

1. **Campaign do website quản lý, dùng giá nền Nhanh (đề xuất):** đáp ứng thao tác sản phẩm/danh mục/toàn website, chỉ tác động kênh web. Mở rộng bộ tính khuyến mãi đã có; không tạo backend mới.
2. Bảng giá Nhanh: code đã đọc giá SKU cụ thể nhưng phải quản lý chính sách bên Nhanh, chưa đáp ứng thao tác theo % trên admin web; phù hợp hơn nếu doanh nghiệp muốn đồng nhất mọi kênh.
3. Giảm chỉ trên frontend: loại bỏ vì giỏ/checkout/Nhanh có thể lệch tiền, không sắp xếp/lọc toàn danh sách đúng giá thực bán.

## Model tối thiểu

Đề xuất lưu bảng mới `discount_campaigns`, revision giá và audit campaign trong `commerce.sqlite` trên persistent volume, cùng database đang chốt quote/đơn; không tạo DB trong app admin. Thay đổi campaign và audit của nó phải cùng transaction. Màn nhật ký có thể ghép thêm audit campaign vào API hiện tại; không giả định ghi qua hai SQLite file là atomic.

- `id`, `name`.
- `scope`: `all` / `products` / `categories`.
- `targetIds`: ID model hoặc danh mục ổn định của catalog backend, không dùng tên hoặc SKU code có thể đổi. Phạm vi all không có target IDs.
- `percent`: đề xuất số nguyên 1..99; không hỗ trợ miễn phí sản phẩm ở bản đầu.
- `startsAt`, `endsAt`: lưu ISO UTC, nhập/xem theo Asia/Ho_Chi_Minh; khoảng `[startsAt, endsAt)`.
- `state`: draft / enabled / paused. Trạng thái “sắp diễn ra / đang chạy / hết hạn” suy ra từ state và thời gian, không cần cron đổi trạng thái.
- `allowCoupon`: đề xuất mặc định false cho các dòng đang hưởng campaign; các dòng khác tiếp tục theo chính sách voucher hiện tại.
- `revision`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`.

Ghi lịch sử cùng transaction, kiểm revision để tránh hai nhân viên ghi đè. Tạm dừng thay vì xóa campaign đã dùng trong đơn. Các lựa chọn model trên là đề xuất kỹ thuật, chưa phải chính sách đã duyệt.

## Quy tắc tính tiền đề xuất

1. Đọc catalog Nhanh đã đồng bộ và các campaign đủ hiệu lực ở backend.
2. Match model/category; bản đầu danh mục là đúng category ID hiện trên model, không tự mở rộng con cháu nếu chưa thống nhất. UI cần ghi rõ.
3. Với mỗi biến thể, lấy giá nền Nhanh hiện tại và tính `Math.round(listPrice * (100 - percent) / 100)` đến 1 đồng.
4. So sánh với các giá sale Nhanh hiện đang được cho phép; chọn giá hợp lệ thấp nhất, không giảm nối tiếp trên giá đã giảm. Tie được quyết định ổn định theo ID có namespace nguồn, bảo đảm metadata và chính sách voucher nhất quán. Đề xuất chính sách winner-only: chỉ chính sách coupon của ưu đãi thực sự thắng mới áp dụng; campaign đắt hơn không được chặn coupon của ưu đãi Nhanh thắng.
5. Không ghi đè giá nền. Trả `unitPrice` theo hợp đồng hiện tại là giá nền cùng `saleUnitPrice`, thông tin chương trình và % thực tế để hiển thị. Chỉ coi là sale nếu giá thực bán >0 và thấp hơn giá nền.
6. Nếu giá Nhanh đổi, giá campaign đổi theo sau lần đồng bộ; ghi rõ trong màn tạo và preview. Khi mẫu đổi danh mục hoặc có mẫu mới, membership được xác định động theo catalog hiện tại.
7. Tính trước bước lọc giá/sắp xếp/phân trang. Các bộ lọc giá dùng giá thực bán của biến thể phù hợp màu/size.
8. Chi tiết, mua nhanh, giỏ, shipping threshold và quote dùng cùng hàm chọn giá. Trình duyệt không tự quyết định số tiền bị thu.
9. Quote/submit kiểm tra lại; khi giá thay đổi, yêu cầu quote mới và hiển thị cho khách thay vì âm thầm chốt giá khác. Giữ giới hạn hiệu lực không vượt thời điểm kết thúc campaign; kiểm tra thay đổi lịch/campaign khi gửi đơn. Lưu revision trong quote và kiểm lại revision ngay bên trong transaction chấp nhận đơn, cùng database campaign, để tránh campaign bị tạm dừng giữa lượt tính async và commit đơn. So sánh cả metadata/revision, không chỉ số tiền vì hai campaign có thể bằng giá nhưng khác chính sách.
10. Đơn lưu snapshot giá nền, giá bán, campaignId/revision và khoản giảm tại thời điểm chốt. Không tính lại đơn cũ khi sửa campaign. Payload Nhanh giữ giá thực bán từng SKU; khoản giảm campaign không được gửi lần hai dưới dạng giảm tổng đơn.
11. `allowCoupon=false` của campaign thắng phải loại dòng đó khỏi voucher độc lập với `coupon.notWithSale`; không chỉ dựa vào cờ của coupon hiện tại. Đề xuất giữ quy tắc minOrder/maxOrder đang có: xét tổng giỏ sau giá sale, trước voucher, có tính cả dòng không đủ điều kiện hưởng voucher; khoản voucher chỉ phân bổ trên dòng đủ điều kiện. UI/chính sách voucher phải nói rõ điều này.
12. Campaign hoạt động độc lập với cờ Flash Sale Nhanh; có cờ website riêng mặc định tắt để rollout an toàn. Không vô tình bật voucher/loyalty hoặc giá bảng Nhanh khác.

Ví dụ 11/11: giá nền chân váy A 500.000đ. Toàn website -10%, danh mục chân váy -15%. Chọn 425.000đ, không phải 375.000đ hoặc 382.500đ. Áo B 400.000đ chỉ hưởng toàn website => 360.000đ. Hết 11/11 theo giờ Việt Nam thì trở về giá nền, nếu không có chương trình khác.

## Tận dụng source hiện có

- `server/promotions/engine.ts`: đã có chọn giá sale thấp nhất, voucher/points và priceValidUntil. Mở rộng nguồn/metadata và dùng một hàm lựa chọn giá chung.
- `server/commerce/service.ts`: có `listProducts` / `withSalePrices` / `promote` / quote reprice. Sửa các điểm này, không viết lại đường lấy sản phẩm Nhanh.
- `features/commerce/contracts.ts`: đã có `saleUnitPrice` / `saleEndsAt`; thêm metadata cần thiết tương thích ngược.
- Các components hiện dùng thêm `/api/engagement/promotions` và tự chọn sale; chuyển chúng sang giá server hoặc cùng contract nhất quán để không hiển thị hai giá khác nhau trong lúc tải.
- Cơ chế flash snapshot nạp nền hiện có thể chưa sẵn sàng ở lần đọc đầu; campaign website cần đọc xác định ngay và invalidation theo revision, không dựa vào việc cache “ấm”. Cache không được đi qua mốc startsAt/endsAt; bảo đảm revision nhất quán qua worker/process.
- Cursor danh sách cần nhận diện phiên bản giá/catalog; khi chương trình thay đổi giữa các trang, trả tín hiệu làm mới danh sách thay vì dùng offset cũ trên thứ tự giá mới.

Không đưa mọi campaign vào `programs` của homepage Flash Sale một cách máy móc: HomeFlash/Offers hiện đọc stream này. Giá sale và nội dung trưng bày là hai đầu ra riêng. Chỉ xuất hiện tại Flash Sale khi có cấu hình trưng bày riêng đã được yêu cầu.

## API và UI đề xuất

Backend mở rộng API hiện tại, vẫn dùng auth/origin/audit:

- `GET /api/admin/campaigns`: danh sách và trạng thái theo server time.
- `POST /api/admin/campaigns/preview`: tác động dự kiến trên toàn catalog, số model/SKU và giá mẫu, không ghi.
- `POST /api/admin/campaigns/save`: tạo/sửa draft cùng revision; target validation, khoảng thời gian và % hợp lệ.
- `POST /api/admin/campaigns/state`: bật/tạm dừng, có revision, lý do và xác nhận.
- API tìm sản phẩm/danh mục phía admin cần phân trang trên toàn catalog. Không dựa vào danh sách products giới hạn 100 đang dùng để chọn mục tiêu campaign.

Thêm whitelist cụ thể cho các route trên tại gateway app admin; không mở proxy tùy ý.

UI danh sách có tìm kiếm, lọc trạng thái; form tên, phạm vi, chọn mục tiêu, %, thời gian Việt Nam, chính sách voucher; preview trước bật; hiển thị số sản phẩm bị tác động và ví dụ giá trước/sau. Không tự tạo hoặc bật campaign trong nghiệm thu live.

## Triển khai để giữ web đang chạy

1. Viết tests và code trong checkout/nhánh riêng của repository storefront; không build đè `.next` đang phục vụ hoặc thay dữ liệu live.
2. Tạo migration additive và flag mặc định OFF. Flag OFF phải giữ nguyên kết quả giá/các endpoint cũ; không bắt buộc đọc bảng campaign mới trong luồng cũ.
3. Test với SQLite tạm, catalog giả lập và Nhanh mock: không tạo đơn thật, không gửi giá hoặc cập nhật CRM thật.
4. Nghiệm thu staging: CRUD/preview, phạm vi all/product/category, chồng chương trình, bắt đầu/kết thúc, giá nền đổi, voucher/mixed cart, cache lạnh/nóng, hai worker, sửa đồng thời, lọc/sort/phân trang, quote reprice và mapping đơn Nhanh.
5. Chuẩn bị image/release, backup SQLite và kế hoạch rollback cụ thể trước khi yêu cầu duyệt deploy. Giữ flag OFF khi deploy code trước; bật tính năng sau kiểm chứng. Không tự redeploy website hoặc bật sale thật trong bước thiết kế này.

## Những việc chưa hoàn thành

Chưa viết code campaign, chưa có API campaign trên backend live, chưa chạy migration hoặc deploy. Cần duyệt đề xuất chính sách (% nguyên, không cộng dồn, coupon mặc định không dùng trên dòng campaign, danh mục đúng ID) trước triển khai tiền thật.

## Builder review

Đã rà source lần hai: bổ sung kiểm revision trong transaction chốt đơn, winner-only coupon và quy tắc ngưỡng voucher ở giỏ hỗn hợp. Các mặc định chính sách là đề xuất cần duyệt cùng bản thiết kế, chưa thay đổi hành vi live.
