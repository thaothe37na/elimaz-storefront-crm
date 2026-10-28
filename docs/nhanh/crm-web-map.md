# Nhanh CRM ↔ website ELIMAZ — bản đồ chức năng

Rà ngày 28/10/2026, chỉ đọc (không lưu, sửa gì trên Nhanh). Nguồn:
- Toàn bộ menu quản trị nhanh.vn (Sản phẩm, Kho hàng, Kênh bán, Đơn hàng, Khách hàng, Website, Khuyến mại, Cài đặt) và form sản phẩm, danh mục, thuộc tính.
- Toàn bộ 82 trang tài liệu API v3. Chi tiết từng endpoint xem [api-v3-catalog.md](api-v3-catalog.md).
- Dữ liệu thật đọc qua API: 2.268 dòng sản phẩm, 291 mẫu đang bán.

Nguyên tắc:
- Nhanh là nguồn dữ liệu duy nhất. Website chỉ đọc; ghi duy nhất `order/add`.
- Cái gì Nhanh có và API trả về thì web đọc, không fix cứng.
- Cái gì Nhanh không có, hoặc API không trả về, thì quản trong admin web.

Ký hiệu cột "Web hiện tại":
- ✅ đọc đúng
- ⚠️ fix cứng hoặc đọc sai
- ⛔ chưa đọc
- — không cần

## 1. Sản phẩm

| Ô trên Nhanh | API | Dữ liệu ELIMAZ hiện có | Web hiện tại | Cần làm |
|---|---|---|---|---|
| Tên, mã, mã vạch | list/detail/webhook | đủ | ✅ tên (quy tắc 22/10), mã; ⛔ mã vạch | Mã vạch → dữ liệu Google (gtin) |
| Trạng thái 1/2/3/4 | có | 1: 2058, 2: 210 | ✅ 1 và 2 bán, 4 hết hàng, 3 ẩn | — |
| Danh mục | có | 10 danh mục | ✅ | Xem mục 2 |
| Thương hiệu | list `brandId`, webhook `brand{id,name}` | "Vũ Gia" trên 6 dòng | ⚠️ bảng "Thông tin sản phẩm" ghi cứng ELIMAZ; ⚠️ webhook gửi `brand{}` nhưng web chỉ đọc `brandId`, nên phải chờ lần quét 10 phút | Một hàm thương hiệu chung; đọc cả `brand{}` |
| Xuất xứ (countryName) | có | 1 sản phẩm | ✅ | — |
| Nhãn (tagIds) | có (tên lấy từ product/tags) | 1 nhãn, 0 sản phẩm | ✅ kệ trang chủ Must have/Must try; ⛔ màu nhãn | Bộ sưu tập theo nhãn (thay danh sách fix cứng) |
| **Thuộc tính** | list/detail: name, value, order, orderValue; webhook: name, value | Chỉ Màu sắc, Kích thước | ✅ màu/size; ⚠️ kiểu dáng đoán từ tên; ⚠️ bộ lọc Kiểu dáng/Chất liệu/Độ dài fix cứng | Đọc mọi thuộc tính theo tên; tên, thứ tự, giá trị quản trên Nhanh |
| Giá bán lẻ, VAT | có | đủ | ✅ (đụng tiền) | — |
| **Giá cũ** (prices.old) | có | 0 sản phẩm | ⛔ | Giá gạch (đụng tiền, cần duyệt riêng) |
| Ảnh (avatar, others) | có | 483 có ảnh đại diện | ✅ | — |
| Video (YouTube) | chỉ detail | 0 | ⛔ | Hiện ở trang chi tiết |
| Mô tả ngắn | chỉ detail | 54/291 | ✅ hiện đoạn văn; ⚠️ mô tả Google dùng câu chung | Mô tả Google lấy từ mô tả ngắn |
| Bài viết chi tiết (content) | chỉ detail | 1 | ✅ (khi mô tả ngắn trống) | — |
| Bảo hành (tháng, SĐT, địa chỉ) | có | 0 | ⛔ | Hiện khi có |
| Khối lượng | có | 2246 | ✅ (mặc định 500 g khi trống) | — |
| Dài/rộng/cao | có | 0 | ⛔ | Gửi hãng vận chuyển khi có |
| Ngày tạo | có | đủ | ⚠️ đã lưu `listedAt` nhưng không dùng; "Mới nhất" sắp theo ID | Sắp xếp theo ngày tạo thật |
| Danh mục nội bộ, đơn vị, combo, lô, IMEI, NCC, giá chi nhánh | có | không dùng | — | — |
| Tab Website: Tên khác, SEO, Tags website, UpSale, Thứ tự, Hiển thị trang chủ/SP mới/SP hot, Đặc điểm nổi bật, Khuyến mại | **không có trong API** | — | — | Quản trong admin web nếu cần |

## 2. Danh mục, thuộc tính, thương hiệu

| Chức năng Nhanh | API | Web hiện tại | Cần làm |
|---|---|---|---|
| Danh mục: tên, cha, trạng thái | id, parentId, name, status | ✅ tên; ⛔ cây danh mục cha/con | Hỗ trợ danh mục con khi Nhanh có |
| Danh mục: **Thứ tự** | `order` | ⚠️ sắp theo ID (comment trong code nói "theo Nhanh", thực tế không phải) | Sắp theo `order`, rồi theo ID |
| Danh mục: **Ảnh**, Mô tả chi tiết | `image`, `content` | ⛔ (vòng danh mục trang chủ hiện chữ "ELIMAZ" khi không có ảnh) | Đọc ảnh; mô tả chi tiết có thể dùng cho bảng size theo danh mục |
| Danh mục: Icon, Hiển thị trang chủ, Mô tả ngắn, SEO | không có | — | Admin web nếu cần |
| Thuộc tính: tên, mã, danh mục, nhóm, cha, phải nhập, có thể tìm kiếm | **không có endpoint danh sách**; chỉ thấy tên + giá trị trong sản phẩm | — | Không cần: tên và thứ tự lấy từ thuộc tính trên Nhanh, bộ lọc tự có khi có từ 2 giá trị |
| Thương hiệu | product/brand | ✅ | — |

## 3. Tồn kho, kho hàng

| Chức năng | API | Web hiện tại |
|---|---|---|
| Tồn theo kho | product/inventory + webhook inventoryChange | ✅ đúng kho của web |
| Xuất nhập, chuyển, kiểm kho, vị trí, hạn mức, dự báo | bill/*, inventory/* | — không cần cho web |

## 4. Đơn hàng, vận chuyển

| Chức năng | API | Web hiện tại |
|---|---|---|
| Tạo đơn | order/add (chặn trùng bằng appOrderId) | ✅ (đơn thử có ghi chú) |
| Trạng thái đơn | order/list + webhook | ✅ chỉ đơn web tạo |
| Phí ship, hãng | shipping/fee, carrier, location | ✅ theo cách CRM (tài khoản type 2) |
| Mã giảm giá trong đơn | Nhanh **không tự tính**; web tính rồi gửi `discountAmount` | ✅ |
| Sửa/hủy đơn | order/edit (chỉ gửi trường đổi; không sửa dòng hàng) | — web không sửa đơn (quy tắc chỉ đọc) |

## 5. Khách hàng

| Chức năng Nhanh | API | Dữ liệu | Web hiện tại |
|---|---|---|---|
| Danh sách khách: điểm, cấp độ, nhóm, tổng mua | customer/list (`points`, `level{}`, `group{}`, `totalAmount`) | 5 cấp độ theo tổng tiền/tháng (Phổ thông 200k–500k … Private ≥ 3tr); 4 nhóm | ⚠️ trang Thành viên chờ điền hạng **trong code** (`features/content/loyalty.ts`), tắt bằng cờ |
| Định nghĩa cấp độ (ngưỡng) | **không có endpoint** | — | Khi bật Thành viên: hạng của từng khách đọc từ customer/list; bảng ngưỡng giữ trong admin web |
| Tích điểm (tỷ lệ) | không có endpoint cài đặt | chưa cài | — |
| Thêm khách | customer/add (không có sửa) | — | — |

## 6. Khuyến mại

| Chức năng Nhanh | API | Dữ liệu | Web hiện tại |
|---|---|---|---|
| Mã giảm giá (coupon) | promotion/batch, couponcode, couponproduct (đọc) | 3 chương trình | ✅ đọc |
| Bảng giá | pricelist, pricelistproduct | 0 | ✅ đọc (flash) |
| Chiết khấu | **không có API** | 0 | Thay bằng chiến dịch % trong admin web |
| Quà tặng | product/gift | 0 | ⛔ |
| Tích điểm, đổi điểm, hoa hồng | không có API cài đặt | chưa cài | — |

## 7. Module khác

- **Website của Nhanh** (Nội dung, Menu, Tin tức, Tag, Banner, Album…): dành cho web do Nhanh host. ELIMAZ dùng web riêng, các mục này trống và không có trong API POS v3. Banner, menu và nội dung quản trong admin web.
- **Kênh bán** (Shopee, TikTok, Lazada…): ecom/shop, ecom/return. Web không cần; đơn các kênh đã tính vào "Đã bán".
- **Cài đặt**:
  - nhãn đơn/khách/sản phẩm: có tags trong đơn;
  - thanh toán: chưa có tài khoản ngân hàng;
  - đơn hàng: ngày tạm giữ 20, ngày đang chuyển 180.

  Web không đọc phần cài đặt.

## 8. Webhook

- Có sự kiện: productAdd/Update/Delete, inventoryChange, orderAdd/Update/Delete/PartialReturn.
- **Không có** sự kiện cho: danh mục, thương hiệu, nhãn, khách, coupon, bảng giá. Những dữ liệu này đọc lại định kỳ.
- productUpdate **có** thuộc tính, tagIds, `brand{}`, `prices.old`, `category{}`. **Không có** mô tả và bài viết, nên mô tả phải đọc lại bằng product/detail.

## 9. Lỗi và điểm yếu trong code hiện tại

| # | Chỗ | Vấn đề |
|---|---|---|
| 1 | `components/ProductDetails.tsx:483` | Thương hiệu ghi cứng "ELIMAZ" (dòng 236 lại đọc từ Nhanh) |
| 2 | `server/nhanh/store.ts:228`, `sync.ts:153` | Bỏ `order` của danh mục, sắp theo ID |
| 3 | `server/nhanh/sync.ts:47` | Webhook gửi `brand{id,name}` nhưng chỉ đọc `brandId` |
| 4 | `app/san-pham/page.tsx:35-44` | Lọc thuộc tính chạy ngoài luồng danh sách: mất phân trang, đọc cả catalog 2 lần; API danh sách không nhận tham số này |
| 5 | `components/QuickAdd.tsx:80` | Bảng size chọn theo tên sản phẩm; trang chi tiết chọn theo danh mục, nên 2 nơi có thể khác nhau |
| 6 | `app/tim-kiem/page.tsx:39` | Bộ lọc nhanh chỉ đếm 100 sản phẩm, còn `/san-pham` đếm tất cả |
| 7 | `server/commerce/service.ts:1839` | "Mới nhất" sắp theo ID thay vì ngày tạo; `listedAt`/`isNew` không dùng |
| 8 | `sync.ts`/`store.ts`/`source.ts` | Mỗi trường mới phải sửa khoảng 7 chỗ, kèm một đoạn SQL riêng và tăng `CATALOG_SCHEMA` bằng tay |
| 9 | `nhanh_state` | Mỗi nơi tự parse JSON, có chỗ ép kiểu không kiểm tra |
| 10 | nhiều file | 7 hàm chuẩn hóa chữ, 2 danh sách size, 2 bộ tên thuộc tính |
| 11 | `server/commerce/service.ts` (2.389 dòng) | Trộn dữ liệu mẫu, đơn, giá, thanh toán và truy vấn danh sách |
| 12 | `server/nhanh/webhook.ts:41` | Mở kết nối DB mới mỗi lần gọi |

Giữ nguyên vì đang tốt:
- Lớp gọi API: danh sách đường dẫn cho phép, chặn ghi trước khi gửi mạng, xử lý "không rõ kết quả" của order/add, tôn trọng giới hạn tốc độ.
- An toàn mặc định: không có token thì không dùng dữ liệu mẫu.
- Hộp thư webhook: chống trùng, tối thiểu dữ liệu.
- Quy tắc dữ liệu cũ không ghi đè dữ liệu mới.
- Cache theo phiên bản.
- Ánh xạ theo danh sách cho phép, không lộ giá vốn.
- Bộ test tích hợp Nhanh.

## 10. Cấu trúc đích và thứ tự sửa

```
server/nhanh/
  transport/   client.ts, config.ts                  (giữ nguyên)
  schema/      product.ts: MỘT bản ghi nguồn + bảng khai báo trường
               {key, parse, scope: model|variant, onMissing: keep|clear}
               category.ts (id, name, parentId, order, image, content), tag, brand, inventory, order, fee
  snapshot/    store.ts (một kết nối, gồm cả inbox), merge.ts (quét đủ: thiếu = xóa; webhook: thiếu = giữ),
               state.ts (khóa có kiểu: stateKey("productBrands", schema))
  sync/        catalog.ts, derived.ts (hãng ship, thời gian giao, đã bán), webhooks.ts
  live/        shipping.ts, inventory.ts, orders.ts   (đụng tiền)
server/catalog/
  source.ts    interface CatalogSource {products, categories, variant(id)}
  nhanh.ts     chuyển bản sao → sản phẩm web (thương hiệu, thuộc tính, cây và thứ tự danh mục, bảng size: tính 1 lần ở server)
  fixture.ts   dữ liệu mẫu, tách khỏi service.ts
  query.ts     lọc (cả thuộc tính), sắp xếp, phân trang, đếm bộ lọc
features/catalog/  text.ts (một hàm chuẩn hóa), sizes.ts (một thứ tự size), hàm hiển thị thuần
```

Phiên bản bản sao tính tự động từ bảng khai báo trường. Thêm trường thì tự quét lại một lần, không cần SQL tay, không cần tăng số bằng tay.

| Bước | Việc | Đụng tiền? | Kiểm thử |
|---|---|---|---|
| 1 | Gộp hàm trùng (chuẩn hóa chữ, size), khóa `nhanh_state` có kiểu, bỏ code chết | Không | unit + e2e tìm kiếm |
| 2 | Một schema nguồn + bảng khai báo trường + gộp webhook chung + phiên bản tự động. Test "golden": dữ liệu Nhanh ghi lại phải cho ra bản sao giống hệt code cũ | **Có** (giá, tồn) | **Toàn bộ e2e** (chromium, promo, webkit) |
| 3 | Chuyển phần biến đổi dữ liệu về `catalog/nhanh.ts`: thương hiệu, thuộc tính, bảng size tính ở server | Không | e2e trang chi tiết, bảng size, layout |
| 4 | Thứ tự, ảnh, cây danh mục từ Nhanh | Không | unit + e2e trang chủ, danh mục |
| 5 | `catalog/query.ts`: lọc thuộc tính trong luồng danh sách, API nhận tham số mới | Có (sắp theo giá sale) | unit + e2e danh sách + promo |
| 6 | (Bỏ, chủ shop 28/10: mọi thứ quản trên Nhanh, không làm màn admin thuộc tính) | — | — |
| 7 | Tách dữ liệu mẫu khỏi `service.ts` | **Có** | **Toàn bộ e2e** |

Giữ nguyên `PublicProduct` và API `/commerce/v1/catalog` tới hết bước 4; bước 5 chỉ thêm tham số tùy chọn.

## 11. Hạng mục sửa (chốt 28/10/2026, chờ chủ shop duyệt)

Mức kiểm thử:
- **Thường**: unit + typecheck + lint + e2e các trang bị ảnh hưởng.
- **Đầy đủ**: toàn bộ e2e chromium, promo và webkit, bắt buộc khi đụng tiền hoặc đơn.

### A. Nền tảng (không đổi giao diện)

| ID | Việc | Kiểm thử |
|---|---|---|
| A1 | Gộp code trùng (chuẩn hóa chữ, thứ tự size), khóa `nhanh_state` có kiểu, bỏ code chết | Thường |
| A2 | Một bản ghi nguồn Nhanh + bảng khai báo trường + gộp webhook chung + phiên bản tự động. Đọc thêm (chỉ lưu, chưa hiện): đủ thuộc tính kèm thứ tự, `brand{}` của webhook, giá cũ, video, bảo hành, mã vạch, kích thước gói; danh mục: thứ tự, ảnh, mô tả, trạng thái | Đầy đủ + test so sánh kết quả cũ/mới |
| A3 | Lớp catalog: biến đổi dữ liệu ở server (`catalog/nhanh.ts`), nguồn dữ liệu chung, tách dữ liệu mẫu khỏi `service.ts` | Đầy đủ |
| A4 | Truy vấn danh sách: lọc thuộc tính trong luồng chính có phân trang, đếm bộ lọc giống nhau ở `/san-pham` và `/tim-kiem` | Thường + promo |

### B. Sửa hiển thị sai (có bản xem thử)

| ID | Việc | Kiểm thử |
|---|---|---|
| B1 | Thương hiệu ở bảng "Thông tin sản phẩm" lấy từ Nhanh, dùng chung một hàm với dòng trên | Thường |
| B2 | Danh mục theo "Thứ tự" trên Nhanh; dùng ảnh danh mục Nhanh khi có | Thường |
| B3 | Bảng size chọn theo danh mục ở mọi nơi (Thêm nhanh = trang chi tiết) | Thường |
| B4 | "Mới nhất" sắp theo ngày tạo trên Nhanh | Thường + promo |

### C. Thuộc tính sản phẩm

| ID | Việc | Ai làm |
|---|---|---|
| C1 | Danh sách thuộc tính và giá trị theo hàng thật; thử trên 1 mẫu rồi mới nhập hàng loạt | Tôi soạn, nhân viên tạo trên Nhanh |
| C2 | Bảng "Thông tin sản phẩm" hiện thuộc tính theo thứ tự Nhanh | Web |
| C3 | Bộ lọc tự sinh theo danh mục | Web |
| C4 | (Bỏ, chủ shop 28/10) Không có màn admin: tên, thứ tự, giá trị quản trên Nhanh; bộ lọc tự có | — |
| C5 | Kiểu dáng đoán từ tên chỉ là dự phòng cho mẫu chưa có thuộc tính, tự hết khi nhập đủ | Web |

### D. Đơn hàng (đụng đơn, kiểm thử đầy đủ)

| ID | Việc | Lý do |
|---|---|---|
| D1 | Xử lý webhook `orderDelete`, `orderPartialReturn` | Hiện web nhận nhưng bỏ qua: đơn bị xóa hoặc trả một phần trên Nhanh vẫn hiện trạng thái cũ cho khách |
| D2 | Đối soát định kỳ đơn web bằng `order/list` theo `updatedAtFrom` (cửa sổ 31 ngày) | Nhanh chỉ gửi lại webhook 3 lần; rớt webhook thì trạng thái đơn đứng yên |

### E. Làm sau, khi Nhanh có dữ liệu (đề xuất)

| ID | Việc | Ghi chú |
|---|---|---|
| E1 | Giá cũ → giá gạch | Đụng tiền; quy tắc ưu tiên với flash và chiến dịch phải duyệt |
| E2 | Video và bảo hành ở trang chi tiết | |
| E3 | Bộ sưu tập theo Nhãn Nhanh, thay danh sách sản phẩm fix cứng | |
| E4 | Dữ liệu sản phẩm cho Google: mã vạch, thương hiệu, mô tả ngắn, thuộc tính | |
| E5 | Thành viên: hạng khách đọc từ `customer/list` | Khi bật Thành viên |
| E6 | Gửi kích thước gói cho hãng vận chuyển | Đụng phí ship |

### F. Không làm được từ Nhanh (API không trả về)

- SEO meta, Tên khác, Thứ tự sản phẩm, "Hiển thị trang chủ / SP mới / SP hot", Đặc điểm nổi bật, khuyến mại trong tab Website.
- Icon, SEO, "hiển thị trang chủ" của danh mục.
- Cài đặt thuộc tính (phải nhập, có thể tìm kiếm, nhóm).
- Chương trình chiết khấu; ngưỡng cấp độ khách; tỷ lệ tích điểm.

→ Quản trong admin web nếu cần, hoặc đề nghị Nhanh mở API.
