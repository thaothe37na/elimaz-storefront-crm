# Task 216 (M5-33) — Mockup flash sale trên website (không code) — Điểm dừng C

## Mục tiêu

Mockup đủ trạng thái của flash sale có suất (CRM) trên website, theo quy trình "When a change alters what shoppers
see" của `CLAUDE.md` gốc và `apps/storefront-giftstatus/DESIGN.md`: trang so sánh "Hiện tại / Đề xuất", ảnh 390, 1512,
360 với dữ liệu cứng, danh sách hành vi mới. Không code tính năng (Task 217).

**Bản chốt:** `docs/design/lab/mockups/flash-sale-216/index.html` (mở trực tiếp trong trình duyệt; ảnh trong `img/`).

## Ảnh hưởng

| Tệp | Nội dung |
|---|---|
| `docs/design/lab/mockups/flash-sale-216/flash-mock.css` | Lớp CSS mockup: chỉ token có sẵn (`--s-*`), góc 2/8/14/tròn, cỡ chữ đang dùng; tái dùng `.hfs-t/.hfs-clock/.hfs-all` (dải chốt 05/11), thẻ `.pc` thật, `.warnbox`, `.radio2`, `.sheet`. |
| `docs/design/lab/mockups/flash-sale-216/flash-mock.js` | Dựng trạng thái trên trang dev thật: `FM.home/page/pdp/sheet/hold`. Dữ liệu cứng: 12 món, tên dài, sắp hết, hết suất. |
| `docs/design/lab/mockups/flash-sale-216/shoot.mjs` | Chụp 57 ảnh (Hiện tại + Đề xuất) từ bản dev fixture. Chỉ mở trang; không phải e2e. |
| `docs/design/lab/mockups/flash-sale-216/index.html`, `img/*.jpg`, `img/index.json` | Trang so sánh và ảnh. |
| `docs/tasks/task-216.md` | Tệp này. |

Không đụng `src/`, `lab.css` (không sinh lại), `apps/storefront`, `apps/admin`, `apps/crm`. Không có khóa, không có dữ
liệu cá nhân thật (tên/SĐT/địa chỉ trong ảnh là dữ liệu mẫu).

## Bản chốt (thay chủ shop, 27/11)

Hướng A "Sản phẩm nổi bật" (mockup 04/11), làm lại theo luật đã duyệt sau 04/11:

- **Trang chủ:** khối riêng ngay sau khung banner (thay dải mỏng hiện tại). Đầu khối: tia sét + "Flash sale" đỏ + tên
  đợt + chip "−n%" (ẩn dưới 390px như luật cũ), đồng hồ ô tối "Kết thúc sau hh:mm:ss", "Xem tất cả" (có số món khi > 4).
  Dòng phụ "Mỗi khách 1 suất mỗi món · Mua ngay, không qua giỏ". Laptop: món giảm sâu nhất là thẻ nổi bật rộng 2 cột
  (ảnh, "Giảm sâu nhất", giá đỏ 26px, "Tiết kiệm…", thanh đã bán, giới hạn, nút "Mua ngay") + 3 thẻ (2 thẻ ở 1000–1439px).
  Dưới 1000px: thẻ thường vuốt ngang (2,3 thẻ mỗi màn), không có thẻ nổi bật. Thẻ = thẻ sản phẩm hiện có, bỏ nút giỏ
  nhanh và chấm màu; giá đỏ + giá gạch, nhãn −n%, thanh "Đã bán x/y".
- **Trạng thái:** sắp bắt đầu ("Bắt đầu sau", "n suất", nút nhạt "Mở bán lúc 20:00"); đang diễn ra; sắp hết ("Sắp hết ·
  còn n", chữ đỏ); hết suất (ảnh mờ, nhãn "Hết suất", "có thể mở lại"); đã kết thúc (chip "Đã kết thúc", giá thường);
  tạm ngưng (chip "Tạm ngưng" + một dòng `.warnbox`, không giá flash); không có đợt (không có khối).
- **Trang flash sale riêng** ("Xem tất cả"): đầu trang nền hồng nhạt với đồng hồ, lưới thẻ 5/4/2 cột, đợt sắp tới ở dưới.
- **Trang sản phẩm:** ô flash sale (nền `--s-soft`, góc 8px): tiêu đề + đồng hồ, giá, thanh đã bán "còn n suất · mỗi khách
  tối đa 1"; một nút "Mua ngay giá flash" + câu "không qua giỏ, không dùng kèm mã". Sắp mở / đã mua đủ: nút nhạt. Hết
  suất: giá thường + ô xám "Flash sale · Hết suất… Có thể mở lại…" + hai nút thường. Tạm ngưng: giá thường + `.warnbox`.
- **Nhập SĐT (FS18):** bottom sheet (điện thoại) / hộp giữa màn hình (laptop) "Giữ suất flash sale": món, ô SĐT 16px,
  "Giữ suất". Kết quả: SĐT sai, "Đang đông, đang thử lại… 3 giây" (lần 2/5, nút khóa), "Vừa hết suất" (+ "Mua giá
  thường"), "Bạn đã mua đủ số lượng cho phép", "Thao tác quá nhanh".
- **Trang giữ suất:** trang đặt hàng hiện có, thay thanh bước bằng dải "Suất của bạn được giữ đến hh:mm" + đồng hồ đỏ
  mm:ss; SĐT khóa ("Đã dùng để giữ suất"); địa chỉ, hãng giao, phí ship, tổng; "Hoàn tất đặt hàng" (COD); không ô mã
  giảm. Hết giờ: trang trạng thái "Hết thời gian giữ suất" + "Quay lại flash sale".

## Hành vi mới (chốt thay chủ shop, ghi để chủ shop xem lại)

1. Mua ngay, không qua giỏ; không dùng kèm mã (QĐ6). 2. Phải nhập SĐT trước khi giữ suất. 3. Tự thử lại khi đông (tối
đa 5 lần, cùng khóa). 4. Trang giữ suất có đồng hồ theo `expiresAt`, nút trên cùng "Quay lại sản phẩm". 5. Tạm ngưng khi
CRM không trả lời, món thường mua bình thường. 6. Hết suất → mua giá thường nếu kho thường còn. 7. "Xem tất cả" sang
trang flash sale riêng, không có bộ lọc. 8. Đợt hết giờ khi đang xem → "Đã kết thúc"; tải lại → khối ẩn. 9. Món đang
flash: bỏ "Thêm vào giỏ" và ô số lượng; đã mua đủ suất → giá thường, hai nút thường.

## Quyết định thay chủ shop

- **Chốt hướng A** (điều phối viên, theo ủy quyền 27/11 của chủ shop "m chốt solution nào mà đẹp, tiện, dễ sử dụng,
  trực quan… là đc"). B, C loại (dải tối nặng, chữ đè ảnh khó đọc trên điện thoại).
- Hướng A của 04/11 dùng góc 18/10/6px, chữ nghiêng 900, nhãn tròn đập nhịp: **không giữ**, vì DESIGN.md (06/11) chỉ cho
  4 cỡ góc và các luật sau 04/11 thắng. Đầu khối dùng lại đúng kiểu dải chốt 05/11 (tiêu đề kiểu C, ô đồng hồ tối).
- Khối đặt **sau** khung banner thay vì trong khung (dải "gộp lại 1" 05/11): thẻ đầy đủ quá cao để nằm trong khung banner.
- Thẻ nổi bật chỉ trên laptop; điện thoại giữ thẻ thường vuốt ngang (theo yêu cầu "dùng đúng thẻ hiện có, vuốt ngang").
- Trên thẻ flash bỏ nút giỏ nhanh (QĐ6) và chấm màu (giá flash gắn một biến thể).
- Hộp SĐT trên laptop là hộp nhỏ giữa màn hình (`k-dialog`), không phải ngăn kéo phải: đây là một bước mua, không phải
  nội dung đọc. Là hành vi, nằm trong danh sách OK.
- Kế hoạch ghi bản chốt vào `apps/crm/docs/tasks/task-216.md`; luật phiên này giao tệp task ở worktree website, nên ghi ở
  đây, không sửa `apps/crm`.
- Ảnh chụp bằng thư viện Playwright mở trang (giống `scripts/design-shots.mjs`), không chạy bộ e2e/`playwright*.config`.

## Test và bằng chứng

Task không đổi mã chạy. Kiểm theo luật phiên:

```
$ npm run typecheck   → tsc --noEmit (không lỗi)
$ npm run lint        → Checked 444 files in 119ms. No fixes applied.
$ npm test            → crm-contract --check: ok · Test Files 101 passed (101) · Tests 932 passed (932)
  (một lần chạy giữa chừng lúc bản dev tạm đang biên dịch: 6 test quá hạn 5 s; chạy lại khi máy rảnh: 932/932 xanh)
$ APP_ORIGIN=http://127.0.0.1:4186 COMMERCE_MODE=fixture PROMO_FLASH_ENABLED=1 … npx next dev --port 4186   (bản dev tạm, dữ liệu fixture, dừng sau khi chụp)
$ node docs/design/lab/mockups/flash-sale-216/shoot.mjs --base http://127.0.0.1:4186
57 ảnh → …/docs/design/lab/mockups/flash-sale-216/img
```

Soát bằng mắt mọi ảnh (bảng ghép): không tràn ngang, tên dài cắt 1 dòng trên thẻ / 2 dòng trên trang sản phẩm, nút
đủ 48px, chữ ≥ 12px.

`design-critic` vòng 1: chưa đạt, 4 nặng (thẻ nổi bật lúc kết thúc vẫn đỏ + "Giảm sâu nhất"; ô SĐT ở trang giữ suất lệch
chiều cao; còn ô −/+ số lượng dù mỗi khách 1; trạng thái "đã mua đủ" lặp câu và không có đường mua), 6 vừa (hộp thông
báo không cùng kiểu 8px; ô đồng hồ giữ suất đỏ; "Tạm tính" thay vì "Tổng"; nút "Quay lại giỏ hàng"; trang flash bỏ bộ
lọc chưa xin OK; nhãn hết suất 2 dòng làm lệch thẻ), 3 nhẹ. Đã sửa hết trừ #13 (ảnh mẫu không khớp tên dài, chỉ là dữ
liệu thử); #8 và #9 đưa vào danh sách hành vi cần OK; thêm hành vi 9 (bỏ "Thêm vào giỏ" và ô số lượng khi món đang
flash, ngoại lệ luật hàng nút 08/11). Chụp lại đủ 57 ảnh.

`design-critic` vòng 2: 11/12 lỗi đã đạt; còn tên dài bị cắt trong ô "Họ và tên" ở 390/360 (ô 2 cột của trang đặt
hàng hiện có, ô nhập không có dấu …). Không sửa trong mockup: đó là bố cục trang đặt hàng đang chạy, trang giữ suất
dùng lại nguyên form; ghi ở "Việc phát hiện thêm". Đã sửa hai điểm nhẹ (SĐT cùng cách viết 0912345678 ở hộp và trang
giữ suất; câu gợi ý ngắn "Đã dùng để giữ suất, không đổi được.").

## Việc phát hiện thêm

- Trang đặt hàng hiện có (điện thoại 360–390): "Họ và tên" và "Số điện thoại" chung một hàng, tên dài bị cắt trong ô.
  Có từ trước; nếu muốn đổi (họ tên một hàng riêng trên điện thoại) cần mockup riêng cho trang đặt hàng.

- Dưới 390px chip "−n%" ở tiêu đề bị ẩn (luật `lab-adapt.css` có sẵn 05/11); giữ nguyên.
- Task 217 cần dữ liệu "đã bán" theo món (`total − remaining` từ `webFlashCurrent`) và giờ mở; đã có trong hợp đồng Task 204.
- "Mua giá thường" sau khi hết suất chỉ hiện khi kho thường còn hàng (suất flash đã trừ khỏi "có thể bán", QĐ31).

## E2E viết sẵn, chưa chạy

Không có (task mockup, không code). Ca e2e `tests/e2e/flash-sale.spec.ts` thuộc Task 217.

## Reviewer

Agent general-purpose đọc `git diff --cached` và tệp này.

- **Vòng 1: CHƯA ĐẠT.** Phải sửa: (1) câu "suất của bạn được xếp theo lượt bấm đầu tiên" hứa điều kế hoạch không làm (không
  có hàng chờ theo thứ tự, thử lại vẫn qua bộ điều tiết, QĐ21) → đổi thành "hệ thống tự thử lại và không đặt trùng";
  (2) mã trang giữ suất còn ghi SĐT có dấu cách trong khi tệp task ghi đã thống nhất → sửa mã. Nên sửa: "1024–1439" →
  "1000–1439"; thứ tự hành vi 8/9; hai ảnh 360 chưa dùng (đã đưa vào trang); "tối đa 1"/"giữ 10 phút" là mặc định QĐ24,
  Task 217 lấy theo dữ liệu từng món (đã ghi chú trên trang). Đã sửa hết, chụp lại đủ ảnh; thêm: nhãn −% trên ảnh lớn trang sản phẩm theo giá flash (trước còn −10% của giá cũ).
- Đạt ngay vòng 1: không đụng `src/`, `apps/storefront`, `apps/admin`, `apps/crm`; không khóa, chỉ dữ liệu mẫu; đủ trạng thái
  kế hoạch; đúng QĐ6/QĐ24; chỉ token, góc bo và màu có sẵn; tệp task ghi đúng các quyết định thay chủ shop.
- **Vòng 2: ĐẠT.** Kiểm lại câu thử lại, cách viết SĐT, trang so sánh (57/57 ảnh có mặt), nhãn −% ảnh sản phẩm, mục
  Reviewer; vẫn chỉ tệp dưới `docs/`, không có khóa.
