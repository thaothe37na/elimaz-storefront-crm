# Kết nối CRM thật — chỉ đọc (2026-10-21)

Chủ shop cho phép: bật Open API, cấp quyền app 78607 **chỉ đọc sản phẩm/tồn kho**. Không thêm, sửa, xoá gì trên CRM.

## Cấp quyền
- Doanh nghiệp **220244 – Elimaz**, kho **228219 – Elimaz** (chọn 1 kho, không chọn "tất cả kho").
- Màn cấp quyền của Nhanh **tick sẵn toàn bộ quyền** (kể cả thêm/sửa sản phẩm, đơn, hoá đơn, phiếu kho…). Đã bỏ hết, chỉ giữ 5 quyền đọc:
  `productList`, `productDetail`, `productCategory`, `productInventory`, `depotList`. Vpage: không quyền nào.
- Token lưu `.nhanh-live-data/nhanh-token.json` (quyền 600), hết hạn 21/10/2027.

## Khoá chỉ đọc phía website
- Cấu hình chạy `elimaz-storefront-nhanh-readonly`: `NHANH_READ_ONLY=1`, khuyến mại/tích điểm tắt, webhook chưa bật.
- `NHANH_READ_ONLY=1` → client từ chối `order/add` **trước khi gửi mạng** (`NHANH_READ_ONLY`), checkout báo tạm dừng (`CHECKOUT_PAUSED`). Có test.
- Danh sách endpoint được phép vốn chỉ gồm đọc + `order/add`; không có endpoint sửa/xoá nào.

## Lỗi tìm thấy khi nối thật (đã sửa)
- `app/getaccesstoken` thật trả `depotIds` = chuỗi JSON `"[228219]"` và `permissions` = chuỗi JSON `{"pos":[…],"vpage":[]}` (tài liệu ghi là mảng) → website từ chối token. Sửa: chuẩn hoá về danh sách phẳng; thêm test theo đúng dạng thật.
- Lỗi đổi token nay ghi log an toàn (mã lỗi Nhanh / tên trường sai, không có token/secret).
- Hai lần cấp quyền trước bị hỏng do lỗi trên; token cũ tự hết hiệu lực sau 15 phút khi có token mới (theo tài liệu v3).

## Đồng bộ (đọc)
- Gọi: `product/category`, `business/depot`, `product/list`, `product/inventory` (+ 1 lần `product/list` theo id để đối chiếu trạng thái).
- 276 mẫu / 1.819 biến thể / 4 danh mục (Áo, Quần, Chân váy, Bộ đồ ngủ cao cấp).
- **Đang bán (status 2): 22 mẫu / 187 biến thể** → website hiển thị 22 sản phẩm, đủ ảnh (CDN Nhanh), giá 299.000–399.000 đ.
- Tồn kho khớp cột "có thể bán" trên CRM (VD EA26.153 TRẮNG-L = 9, HỒNG-M = 1; số âm hiển thị 0).
- Lúc đầu 1.632 biến thể bị ẩn vì khác "Đang bán", trong đó EA26.140, EA26.142 → EA26.153 ở trạng thái 1 "Mới". Từ 2026-10-21 website bán cả hàng "Mới" (xem Ghi chú).
- `catalogReview = 87` dòng cần xem (thiếu màu/size hoặc dữ liệu không đủ để bán).

## Nguyên tắc
- **Chỉ đọc.** Không thêm, sửa, xoá bất cứ dữ liệu nào trên Nhanh/CRM. `NHANH_READ_ONLY=1` luôn bật; không cấp thêm quyền ghi, không tạo đơn thử.
- Mọi thay đổi trên Nhanh (trạng thái sản phẩm, đơn hàng…) là việc của chủ shop, website không làm.

## Ghi chú
- Quy tắc phía website (chủ shop quyết định 2026-10-21): trạng thái 1 "Mới" và 2 "Đang bán" → bán; 4 "Hết hàng" → hiện nhưng không cho đặt; 3 "Ngừng bán" → ẩn. Không đổi gì trên Nhanh (`mapping.ts` → `publicationForStatus`). Snapshot sau đồng bộ: 1.819/1.819 biến thể ở trạng thái bán được.

## Trạng thái các API đọc (kiểm tra với CRM thật, 2026-10-21)
| Luồng | API Nhanh | Kết quả |
|---|---|---|
| Danh mục | `product/category` | ✅ 4 danh mục |
| Kho | `business/depot` | ✅ kho 228219 (Hà Nội, v2 ward 12621) |
| Sản phẩm + ảnh + giá | `product/list` | ✅ 22 mẫu đang bán |
| Tồn kho | `product/inventory` | ✅ khớp cột "có thể bán" |
| Tỉnh/phường | `shipping/location` | ✅ 34 tỉnh/thành, Hà Nội 126 phường (v2) |
| Hãng vận chuyển | `shipping/carrier` | ✅ Viettel Post, SPX, Best Express… |
| Phí giao | `shipping/fee` | ✅ sau khi sửa: **type 1** (ELIMAZ dùng tài khoản vận chuyển của Nhanh, `accountId=0`). Type 2 trả `carrier.id is invalid`. Phí khách 30.000 đ mọi dịch vụ |
| Báo giá | (website) | ✅ 1 sp: 399.000 + 30.000; 2 sp 798.000 → miễn phí giao (ngưỡng 500.000) |
| Đặt hàng | `order/add` | 🔒 chặn bởi `NHANH_READ_ONLY=1` → `CHECKOUT_PAUSED`, không gửi tới Nhanh |
| Tra cứu đơn | `order/list` | ⛔ ERR_403 — chưa cấp quyền "Danh sách đơn hàng" (chỉ cần khi có đơn) |
| Voucher / bảng giá | `promotion/*` | ⛔ ERR_403 — chưa cấp quyền đọc coupon/bảng giá; voucher & flash sale đang tắt |
| Webhook | — | Chưa bật trên app |

Sửa thêm: `NHANH_SHIP_CONNECTION=1`; lỗi Nhanh nay được ghi log server (mã lỗi + tên trường, không dữ liệu khách).

## Rà soát toàn bộ API đọc trong tài liệu POS v3 (2026-10-21)
Nguồn: 74 trang tại developers.nhanh.group/pos (sitemap). Chỉ xét API đọc (list/detail); bỏ mọi API thêm/sửa/xoá.

| API đọc | Website đang dùng? | Dữ liệu thật ELIMAZ | Đề xuất |
|---|---|---|---|
| product/category, product/list, product/inventory, business/depot | ✅ | có | giữ |
| shipping/location, shipping/carrier, shipping/fee | ✅ | có (type 1) | giữ |
| product/detail → `description` (dự phòng `content`) | ✅ (2026-10-21) | 17/22 sản phẩm có mô tả | Hiện trong "Thông tin sản phẩm" dạng đoạn văn thuần (bỏ HTML/script); chỉ gọi cho sản phẩm đang bán, làm mới 24h/lần hoặc khi có webhook productUpdate; lỗi không làm hỏng đồng bộ |
| product/list → `prices.old` (giá cũ) | ❌ | 0/22 có giá cũ | chưa cần |
| product/list → `tagIds` + product/tags | ❌ | 0/22 có nhãn | chưa cần |
| product/brand | ❌ | không có thương hiệu | bỏ |
| promotion/batch, couponcode, couponproduct | có code, đang 403 | — | cần quyền đọc "Danh sách coupon"; voucher đang tắt |
| promotion/pricelist, pricelistproduct | có code, đang 403 | — | cần quyền đọc "Danh sách bảng giá", "Danh sách sản phẩm trong bảng giá"; flash sale đang tắt |
| product/gift | ❌ | chưa đọc được (chưa cấp quyền) | tuỳ chủ shop có dùng quà tặng |
| order/list, order/history | có code tra cứu | 403 | chỉ cần khi website có đơn |
| customer/list (points, level) | có code (tích điểm) | 403 | tích điểm đang tắt; dữ liệu cá nhân — không cần |
| webhooks product/inventory | có code nhận | chưa bật | nên bật khi có domain (tồn kho cập nhật ngay thay vì 10 phút) |
| product/combo, imei, batch, expire, supplierproduct, internalcategory, unit, bill/*, inventory/*, accounting/*, ecom/*, invoice/list, business/user, department, supplier, zalo/* | ❌ | — | không liên quan website bán lẻ thời trang |

## Thêm quyền đọc (nếu chủ shop muốn)
Không có màn hình riêng: cấp quyền lại qua `https://<domain>/integrations/nhanh/oauth` (cần tunnel/domain đang chạy), giữ 5 quyền cũ và tick thêm quyền **đọc** cần dùng (VD Promotion → "Danh sách coupon", "Danh sách bảng giá", "Danh sách sản phẩm trong bảng giá"). Token mới thay token cũ (token cũ còn hiệu lực 15 phút).

## Cập nhật 12:52 — chủ shop cấp lại quyền
- Token mới có `couponList`, `priceList`, `priceListProduct` → promotion API **hết 403** (code 1).
- Nhưng CRM **chưa có chương trình coupon nào và chưa có bảng giá nào**: API trả 0 dòng; màn Khuyến mại → Chương trình coupon và Thiết lập bảng giá trên nhanh.vn cũng trống. Website đã có sẵn code đọc 2 loại này (voucher/flash sale đang tắt), khi shop tạo trên Nhanh thì chỉ cần bật cờ phía website.
- Token mới cũng mang nhiều quyền khác, kể cả quyền ghi (`orderAdd`, `invoiceIssue`…). Website không dùng được: danh sách endpoint chỉ có API đọc + `order/add`, và `order/add` bị `NHANH_READ_ONLY=1` chặn. Khuyến nghị: khi tiện, chủ shop cấp lại chỉ tick quyền đọc cần dùng.

## Phí giao hàng theo CRM (2026-10-22)
CRM là nguồn sự thật cho vận chuyển. Web làm theo đúng cách nhân viên đang tạo đơn trên Nhanh.
- Đơn trên CRM dùng **tài khoản hãng riêng của shop** (`sendCarrierType 2`). Web đổi sang `NHANH_SHIP_CONNECTION=2`, tức cả launch config readonly và dryrun.
- Trước đây type 2 lỗi vì `shipping/fee` type 2 **bắt buộc `carrier.id`**, mỗi lần gọi chỉ báo phí cho 1 hãng. Giờ web gọi riêng cho từng hãng, chạy song song.
- Hãng và dịch vụ lấy từ đơn thật: đồng bộ đọc `order/list` 30 ngày (chỉ đọc, tối đa 1.000 đơn, 6 giờ/lần) rồi đếm cặp hãng + mã dịch vụ đã dùng. Kết quả 22/10:

  | Hãng | Mã dịch vụ | Số đơn |
  |---|---|---|
  | Best Express | 12490 "Giao Nhanh" | 421 |
  | SPX | DefaultService | 383 |
  | Viettel Post | ECOD | 108 |

  Khách thấy 1 lựa chọn: cặp dùng nhiều nhất mà Nhanh báo được phí cho địa chỉ đó. Phí thu khách là `customerShipFee` Nhanh trả về (30.000 ₫, khớp đơn CRM). Freeship áp dụng sau như cũ.
- Tài khoản hãng shop có: Best 134/173/709, SPX 708, Viettel 972. Hãng khác (GHN, GHTK, J&T) Nhanh báo "Doanh nghiệp không có cấu hình kết nối riêng".
- Dự phòng: chưa đọc được đơn CRM thì dùng `NHANH_PREFERRED_CARRIERS`.
- **Tài khoản Best (đã chốt 22/10, rà soát chỉ đọc trên CRM):** Best có 3 tài khoản, cả 3 đều gắn kho Elimaz. Riêng **709 BEST_ElimazFS1** giới hạn dịch vụ 12490/12491; 134 BEST_ElimazFS và 173 BEST_Elimaz_TX để mặc định. Xem 16 đơn Best rải trong 30 ngày (4 đơn mới nhất + 12 đơn ở mốc 3/10/20/29 ngày): **16/16 dùng 709 BEST_ElimazFS1**. 134 và 173 không thấy dùng. Web báo phí và tạo đơn bằng tài khoản 709 (`NHANH_CARRIER_ACCOUNTS`, mặc định `26:709`). `order/list` không trả tài khoản, nên nếu shop đổi tài khoản Best thì cần sửa biến này. SPX (708) và Viettel (972) mỗi hãng chỉ có 1 tài khoản.

## Thử tạo đơn thật sang Nhanh (2026-10-22, chủ shop cho phép)
- Chủ shop cho phép đúng một thao tác ghi: **tạo đơn web** (`order/add`, nguồn "Website"). Vẫn cấm sửa/xóa mọi dữ liệu khác trên CRM. Đơn test do Sale tự xử lý/hủy; web không hủy đơn.
- Launch config `elimaz-storefront-nhanh-order-trial`: không bật `NHANH_READ_ONLY`, có `NHANH_TEST_ORDER_NOTE` = "ĐƠN TEST TỪ WEBSITE – KHÔNG GIAO HÀNG. Sale vui lòng hủy đơn này." Ghi chú này đứng đầu phần ghi chú của mọi đơn web khi bật. Chạy xong thì tắt server; cấu hình readonly/dryrun vẫn giữ chỉ đọc.
- Đơn test đầu tiên: **#870572250** (web `ELIMAZ-7275e406…`).
  - Sản phẩm: EA26.060-HỒNG-M × 1, giá 299.000 ₫.
  - Vận chuyển: Best Express 12490 "Giao Nhanh", tài khoản BEST_ElimazFS1, phí khách 30.000 ₫, thu hộ (COD) 329.000 ₫.
  - Trạng thái: Mới. Nguồn hiển thị trên CRM: **Website**.
  - Người nhận: "TEST WEBSITE - KHONG GIAO", SĐT là hotline shop.
  - Đã đọc lại qua `order/list` và màn chi tiết đơn trên CRM (chỉ xem).
