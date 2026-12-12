# Danh mục trên Nhanh: cách sắp xếp cho menu mới của web

Ngày 29/10/2026, theo brief của sếp. Menu web sẽ là:

**Sản phẩm mới · Dành cho bạn · Siêu ưu đãi · Áo nữ · Quần nữ · Váy · Set bộ · Đẹp ở nhà**

## 1. Ba mục web tự lấy: không tạo trên Nhanh

| Mục | Web lấy gì | Nhân viên làm gì |
|---|---|---|
| Sản phẩm mới | Mẫu tạo trên Nhanh trong 7 ngày gần nhất. Tuần ít hàng thì vẫn hiện 12 mẫu mới nhất | Không cần làm gì |
| Dành cho bạn | 40 mẫu bán chạy nhất trong 30 ngày (mọi kênh), còn hàng | Không cần làm gì |
| Siêu ưu đãi | Mẫu thuộc chiến dịch giảm giá **đang chạy** có tick **"Hàng cắt mã"** | Admin web → Chiến dịch giảm giá → tạo chiến dịch xả hàng, tick "Hàng cắt mã" |

**Không** tạo 3 mục này thành danh mục trên Nhanh. Mỗi sản phẩm trên Nhanh chỉ thuộc một danh mục: đưa một áo sơ mi vào "Sản phẩm mới" thì nó rời khỏi "Sơ mi nữ", sai báo cáo kho.

Không có chiến dịch "Hàng cắt mã" nào đang chạy thì mục Siêu ưu đãi tự ẩn khỏi menu.

## 2. Danh mục cha – con trên Nhanh

Làm **sau khi** bản web mới đã đưa lên. Nếu làm trước, web đang chạy sẽ hiện "Áo nữ, Quần nữ, Váy" ở mục "Sắp ra mắt".

Sản phẩm **không** bị chuyển danh mục; kho, báo cáo, đơn hàng không đổi. Link trên web đi theo mã danh mục nên đổi tên không làm hỏng link cũ.

1. **Tạo 3 danh mục cha mới** (Sản phẩm → Danh mục → Thêm mới): **Áo nữ**, **Quần nữ**, **Váy**.
2. **Gắn danh mục cha** cho danh mục đang có (mở danh mục → ô "Danh mục cha"):

   | Danh mục cha | Danh mục con |
   |---|---|
   | Áo nữ | Sơ mi nữ (thêm Polo khi có hàng) |
   | Quần nữ | Quần dài nữ, Quần short nữ |
   | Váy | Chân váy nữ, Đầm công sở nữ |

3. **Đổi tên** "HOMEWEAR" thành **"Đẹp ở nhà"**.
4. **Thứ tự menu:** điền ô "Thứ tự" của danh mục cha: Áo nữ 1, Quần nữ 2, Váy 3, Set Bộ 4, Đẹp ở nhà 5. Danh mục con thì điền thứ tự bên trong danh mục cha.
5. **Váy đuôi cá, váy xòe…** là **thuộc tính "Dáng váy"**, không phải danh mục con (xem thuoc-tinh-nhan-vien.md). Khách vẫn lọc được theo dáng váy.

Danh mục chưa có sản phẩm đang bán (Đồ lót nữ, Phụ kiện) web tự hiện ở "Sắp ra mắt".

## 3. Kiểm tra sau khi làm

Sau vài phút, mở elimaz.com:
- Laptop: bấm "Áo nữ" trên thanh menu đen thì mở ra "Tất cả Áo nữ · Sơ mi nữ".
- Điện thoại: Danh mục → bấm "Áo nữ" thì mở ra danh mục con.
- Trang Áo nữ hiện đủ mẫu của các danh mục con.
