# Thuộc tính sản phẩm trên Nhanh — danh sách đề xuất và cách nhập

Bản nháp ngày 28/10/2026, chờ chủ shop duyệt. Giá trị lấy từ hàng thật đang bán: 291 mẫu, gồm tên sản phẩm và tiêu đề "CHẤT LIỆU …" trong mô tả. Bổ sung thêm từ bảng thuộc tính chủ shop gửi.

Mọi thứ quản lý **trên Nhanh**, không có cài đặt nào trong admin web:
- Thuộc tính nhân viên tạo trên Nhanh thì web tự hiện ở "Thông tin sản phẩm", đúng tên như trên Nhanh.
- Thứ tự hiện theo ô **"Thứ tự"** của thuộc tính trên Nhanh.
- Thuộc tính có từ 2 giá trị trở lên thì tự thành bộ lọc ở trang danh sách.
- Không cần sửa code.

## 1. Danh sách đề xuất

**Dùng cho mọi danh mục**

| Thuộc tính | Giá trị |
|---|---|
| Chất liệu | Chéo Ý, Chéo Hàn nhập, Thô Hàn mềm, Linen, Tơ gấm Nhật, Lụa tơ gấm Nhật, Tơ Hàn, Lụa Queen, Lụa satin, Đũi lụa, Tằm Mỹ, Boy Mỹ, Mango, Cotton, Kate, Modal, Bamboo, Nano |
| Họa tiết | Trơn màu, Kẻ sọc, Kẻ caro, Chấm bi, Hoa văn |
| Form dáng | Slim, Regular, Classic, Oversized, Boxy |

**Áo (Sơ mi nữ, Áo vest nữ)**

| Thuộc tính | Giá trị |
|---|---|
| Kiểu cổ | Cổ đức, Cổ sen, Cổ nơ, Cổ V, Cổ bè, Cổ trụ, Cổ Cuba, Button-Down |
| Kiểu tay | Tay dài, Tay ngắn, Vai bồng. Với tay dài có thể thêm thuộc tính con "Măng-sét": Cài cúc, Măng-sét Pháp (dùng ô "Thuộc tính cha") |
| Nẹp cúc | Nẹp nổi, Nẹp giấu cúc |
| Túi ngực | Không túi, 1 túi, 2 túi có nắp |
| Vạt áo | Vạt bầu (sơ vin), Vạt bằng (thả ngoài) |

**Chân váy, Đầm**

| Thuộc tính | Giá trị |
|---|---|
| Dáng váy | Chữ A, Bút chì, Xòe, Suông |
| Độ dài | Ngắn, Ngang gối, Qua gối, Dài |
| Cạp | Cạp cao, Cạp thường |

**Quần**

| Thuộc tính | Giá trị |
|---|---|
| Dáng ống | Suông, Ống đứng, Ống loe |
| Cạp | Cạp cao, Cạp thường |

Ghi chú:
- **Không** dùng tên "Màu sắc", "Kích thước", "Size", "Màu", "Kích cỡ", "Cỡ" cho thuộc tính mới. Các tên này đang dùng để tách biến thể màu và size.
- Gõ tên giá trị thống nhất, ví dụ luôn là "Cổ đức", không lúc "cổ Đức" lúc "Cổ Đức". Web vẫn gộp được hai cách gõ khác chữ hoa, nhưng danh sách trên Nhanh sẽ gọn hơn.

## 2. Cách nhập trên Nhanh

1. **Tạo thuộc tính:** Sản phẩm → Thuộc tính → Thêm mới.
   - Danh mục: chọn đúng danh mục, ví dụ Sơ mi nữ.
   - Nhóm thuộc tính: chọn nhóm, ví dụ Áo nữ.
   - Nhập Tên thuộc tính và Mã thuộc tính (viết liền, không dấu, ví dụ `chatlieu`).
   - **Không** bật "Phải nhập".
2. **Thử trên 1 mẫu trước**, ví dụ EA26.156:
   - Mở sản phẩm cha → khung **Thuộc tính** → chọn giá trị → Lưu.
   - Kiểm tra trên Nhanh: các biến thể màu/size, tồn kho, tên sản phẩm **không đổi**.
   - Báo kỹ thuật kiểm tra phía web. Sau vài phút, trang sản phẩm trên web hiện thông số mới.
3. **Nhập cho các mẫu còn lại:** chọn giá trị ở **sản phẩm cha**.
   - Mẫu chưa nhập thì trang sản phẩm trên web chưa có các dòng thông tin đó.
4. **Tự động:** mẫu nào chưa có thuộc tính thì web tạm hiện "Kiểu dáng" đoán từ tên sản phẩm. Nhập xong trên Nhanh thì web tự thay bằng dữ liệu thật, không cần tắt gì.
