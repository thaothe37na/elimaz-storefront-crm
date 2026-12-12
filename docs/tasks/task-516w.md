# Task 516w — Website đọc số đo sản phẩm `measureCm` từ CRM (làn WEBSITE M5)

## Mục tiêu

CRM Task 516 (đã vào main CRM, merge `0b7f47b6`) gửi `measureCm` (Dài/Rộng/Cao, cm, số nguyên 1–1000, chỉ số đã nhập)
trong `WebProduct` của API web. Website ở CRM mode (`COMMERCE_SOURCE=crm`) đọc nó để dòng "Số đo sản phẩm" ở trang
chi tiết hiện giống hệt nguồn Nhanh. Nguồn Nhanh không đổi; giao diện không đổi (cùng khối, cùng chữ).

## Ảnh hưởng

| Tệp | Thay đổi |
|---|---|
| `contracts/crm-openapi.yaml`, `src/server/crm/contracts.gen.ts` | Sinh lại bằng `npm run crm:contract` từ `apps/crm/openapi/openapi.yaml` (main CRM): thêm `MeasureCm`, `WebProduct.measureCm?`. Cùng lượt sinh còn kéo theo hai thay đổi khác đã có ở main CRM, website chưa dùng: `Error.shortages`/`FlashShortage` (Task 200, API nhân viên dùng chung schema lỗi) và mô tả thứ tự `variants` (Task 513). Không đổi hành vi. |
| `src/server/crm/mapping.ts` | `measureOf(p)`: chép `length/width/height` là số hữu hạn > 0; không còn số nào → không có `measureCm` (không có dòng). Khóa lạ không lọt vào sản phẩm (schema `strictObject`). |
| `src/server/crm/mapping.test.ts`, `src/server/crm/catalog-sync.test.ts` | Test mới (dưới). |
| `docs/tasks/task-218.md` | Bỏ ghi chú "`skip` ca kích thước ở CRM mode" (dòng bảng mã cứng + Việc phát hiện thêm #1), đánh dấu đã xong. |

Không đụng: `apps/storefront`, `apps/admin`, nguồn Nhanh (`nhanh-projection.ts`), `ProductDetails.tsx`, `measure.ts`.
Khóa `CRM_SERVICE_KEY` không liên quan (chỉ đọc thêm một trường từ bản sao catalogue ở máy chủ). Không có dữ liệu cá nhân.

## Test

- `mapping.test.ts` › "measureCm (CRM Task 516)": hai sản phẩm fixture mà e2e đọc (`{88,20}` → "Dài 88 cm · Rộng 20 cm";
  `{30,25,3}` → "Dài 30 cm · Rộng 25 cm · Cao 3 cm"), biên 1 và 1000 ("Cao 1.000 cm"), mỗi ca qua `productSchema`;
  vắng / `{}` → không có trường, không có dòng; số 0, âm, NaN, chuỗi, null bị bỏ từng số, khóa lạ `depth` bị bỏ;
  số đo không phụ thuộc biến thể nào đang bán.
- `catalog-sync.test.ts` › "measurements entered in the CRM reach the product after one sync round": máy chủ CRM giả,
  nhập số đo → sau một vòng 15 s sản phẩm có `measureCm`; nhân viên xóa số đo → dòng mất.
- Đột biến (tay, rồi trả lại): bỏ `...measureOf(p)` → 7 test đỏ; bỏ điều kiện `n > 0` → 1 đỏ; luôn trả `{ measureCm }`
  kể cả rỗng → 4 đỏ.

## Bằng chứng

```
$ npm run crm:contract
crm-contract: wrote …/contracts/crm-openapi.yaml and …/src/server/crm/contracts.gen.ts
$ npx vitest run src/server/crm/mapping.test.ts src/server/crm/catalog-sync.test.ts
 Test Files  2 passed (2)
      Tests  61 passed (61)
$ npm run typecheck   → tsc --noEmit (không lỗi)
$ npm run lint        → Checked 444 files in 62ms. No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  101 passed (101)
      Tests  932 passed (932)
```

## Quyết định thay chủ shop

1. **Không kẹp trần 1000 ở website**: CRM đã chặn 1–1000 khi nhập (422); website chỉ bỏ số không dương/không hữu hạn,
   cùng luật với nguồn Nhanh (`> 0`). Dễ đảo ngược nếu cần.
2. **Chỉ đọc `measureCm` của mẫu**, không lấy từ biến thể như Nhanh (Nhanh lấy SKU đầu khi mẫu trống): CRM chỉ có số đo
   ở mẫu (Task 516), nên không có nhánh dự phòng.
3. **Commit đồng bộ hợp đồng riêng** (như 213b/213d), rồi commit mapping.

## Việc phát hiện thêm

1. `tests/e2e/product-measure.spec.ts` thực ra chưa từng có `skip` CRM trong mã — chỉ ghi chú ở task-218. Spec giữ nguyên
   (chữ mong đợi như cũ); ở CRM mode nó vẫn cần đường dẫn theo slug CRM (`…-<mã>`), là việc chung của bảng mã cứng
   task-218 ("Đường dẫn sản phẩm"), không riêng task này.
2. **Trước khi CRM chạy thật**: Nhanh lấy số đo của SKU đầu khi mẫu trống; CRM chỉ có số đo ở mẫu. Lúc nhập dữ liệu
   Nhanh → CRM cần chép số đo theo cùng luật (mẫu, rồi SKU đầu) vào mẫu, nếu không mẫu chỉ có số đo ở SKU sẽ mất dòng.
   Ghi cho điều phối M5 / phiên CRM.
3. Hợp đồng sinh lại kéo theo `FlashShortage` (Task 200) — làn flash sale của website sẽ dùng khi tới task đó.

## E2E viết sẵn, chưa chạy

- Không thêm spec mới: `tests/e2e/product-measure.spec.ts` (sẵn có, 9 ca: 3 sản phẩm × 360/390/1512) là ca e2e cho
  thay đổi này ở CRM mode; chạy khi đóng mốc (chủ shop 24/11: không chạy Playwright trong task).

## Reviewer

Agent general-purpose, vòng 1 (đọc `git diff --cached` + tệp này, chạy mapping/catalog-sync/contract tests 68/68):
**ĐẠT**, không có mục phải sửa. Kết luận: `measureOf` cùng khóa và cùng luật `> 0` như nguồn Nhanh, bỏ NaN/Infinity/chuỗi/
null; `store.ts` lưu nguyên JSON `WebProduct`, `source.ts` map lại mỗi bản, không có danh sách trường nào làm rơi
`measureCm`; nguồn Nhanh, tiền/đơn không đụng; không khóa dịch vụ hay dữ liệu cá nhân ra trình duyệt/log.
Gợi ý đã làm: đặt lại `changedProductIds` ở bước "xóa số đo" của test đồng bộ. Gợi ý đã ghi: dự phòng số đo SKU khi
nhập Nhanh → CRM (Việc phát hiện thêm #2).
