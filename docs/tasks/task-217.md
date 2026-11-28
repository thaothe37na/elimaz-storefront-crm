# Task 217 (M5-34) — Flash sale trên website

## Mục tiêu
Flash sale qua CRM (COMMERCE_SOURCE=crm và FLASH_SALE_ENABLED): trạng thái, mua với thử lại cùng khóa, trang giữ suất,
tạm ngưng khi CRM ngừng. Giao diện theo mockup chốt Task 216 (hướng A, `docs/design/lab/mockups/flash-sale-216`, 9 hành
vi OK). Đường Nhanh/fixture không đổi; cờ tắt → không hiện gì, mọi đường `flash/*` trả 404.

## Ảnh hưởng

| Tệp | Nội dung |
|---|---|
| `src/server/crm/flash.ts` (mới) | mapFlashState (bỏ món sai/không có trong bản sao), flashState (đệm 2 s, CRM ngừng → paused), flashBuy (một Idempotency-Key + externalRef mỗi phiên×món, X-Attempt tăng, SĐT sai không gọi CRM, 429 too_fast, 503/mất trả lời → busy giữ khóa), flashHold, flashComplete (khóa theo hold+thân, 422 hold_expired). |
| `src/server/crm/store.ts` | bảng `crm_flash` (bản ghi lượt mua theo phiên). |
| `src/server/commerce/service.ts`, `http.ts` | `flash/state` (public, `s-maxage=2`, không cookie), `flash/buy`, `flash/holds/{ref}`, `flash/shipping`, `flash/complete` (cần «Tôi là con người»). |
| `src/server/security/rate-limit.ts` | `flashBuys` 30/10 s mỗi khách. |
| `src/features/flash/client.ts` (mới) | schema, `useFlashState` (một vòng hỏi 5 s cho cả trang, đồng hồ theo giờ máy chủ), `flashFor`, `phaseOf`, `buyWithRetries` (tối đa 5 lần, chờ theo Retry-After, không xếp hàng). |
| `src/components/FlashSale.tsx` (mới) | khối trang chủ (thẻ nổi bật laptop, vuốt ngang điện thoại, sắp mở/đang/sắp hết/hết suất/đã kết thúc/tạm ngưng), trang `/flash-sale`, thẻ flash, đồng hồ. |
| `src/components/FlashBuy.tsx` (mới) | ô flash trang sản phẩm (đang/sắp mở/hết suất/đã mua đủ/tạm ngưng), nút «Mua ngay giá flash», hộp «Giữ suất flash sale» (SĐT, đang đông n/5, vừa hết suất + Mua giá thường, đủ số lượng, quá nhanh). |
| `src/components/FlashHold.tsx` (mới), `src/app/dat-hang/flash/[ref]/page.tsx` (mới) | trang giữ suất: dải giữ đến hh:mm + đồng hồ mm:ss, SĐT khóa, địa chỉ, hãng, phí, Tổng, «Hoàn tất đặt hàng» (COD), không ô mã; hết giờ; thành công. |
| `src/app/flash-sale/page.tsx` (mới) | trang «Xem tất cả» (404 khi cờ tắt). |
| `src/components/ProductDetails.tsx`, `src/app/san-pham/[slug]/page.tsx` | prop `flashSale`; ô flash thay giá, «1 suất» thay ô số lượng, một nút, thanh mua dưới cùng cũng một nút; nhãn −% ảnh theo giá flash. |
| `src/app/page.tsx` | `<HomeFlashSale />` ngay sau khung banner khi cờ bật. |
| `src/components/FocusedChrome.tsx`, `Header.tsx` | trang giữ suất: «Quay lại sản phẩm» / «Sản phẩm». |
| `src/features/commerce/client.ts` | `flash/complete` gửi kèm mã «Tôi là con người». |
| `src/styles/lab-adapt.css` | luật CSS của mockup 216 chép nguyên (chỉ token, 4 cỡ góc) + ẩn «Thêm vào giỏ» ở thanh mua dưới. |
| `tests/support/fake-crm.ts`, `src/server/crm/flash.test.ts`, `src/features/flash/client.test.ts` | CRM giả cho flash; 19 + 10 ca. |
| `tests/e2e/flash-sale.spec.ts` (mới), `playwright.crm.config.ts` | e2e viết sẵn; `E2E_FLASH=1` bật cờ cho bản sao website. |

Commit phụ `5c23582`: đồng bộ hợp đồng CRM (M7 thêm mã lỗi/trường, `WebProduct.preview`), không đổi hành vi.

## Test và bằng chứng

```
$ npx vitest run src/features/flash src/server/crm/flash.test.ts
 Test Files  2 passed (2) · Tests  30 passed (30)
$ npm run typecheck     → tsc --noEmit (không lỗi)
$ npm run lint          → Checked 454 files in 2s. No fixes applied.
$ npm test              → crm-contract --check: ok · Test Files 103 passed (103) · Tests 961 passed (961)
  (lần chạy trước đó: 1 ca tests/rate-limit.test.ts quá hạn khi máy bận; chạy riêng 12/12, chạy lại cả bộ 961/961)
```

Ca kế hoạch → test: mua được trả `expiresAt` [FS02]; `sold_out`; `over_limit`; 503 ba lần rồi bought → 4 lần cùng khóa,
X-Attempt 1→4 [FS04] (máy chủ) và 4 lần gửi cùng thân, chờ theo Retry-After (trình duyệt); mất trả lời rồi gửi lại →
bought đã lưu; CRM ngừng → paused, đặt hàng thường vẫn chạy [FS11]; 5 lần bận → «failed», không xếp hàng [FS11]; thiếu/sai
SĐT → không gọi CRM [FS18]; trang giữ suất → phí từ webShippingQuote → hoàn tất COD [FS15]; hết hạn → expired.

## Quyết định thay chủ shop
- Thử lại do trình duyệt điều khiển (mỗi lần gọi = một lần gửi CRM, máy chủ giữ khóa/attempt) để hiện «Lần thử n/5».
- Mỗi lượt mua qty 1 (mockup không có ô số lượng); giới hạn/giữ phút hiện theo dữ liệu từng món.
- Thêm `flash/holds/{ref}`, `flash/shipping`; flash/buy không đòi Turnstile (QĐ4), flash/complete có.
- clientIp: chỉ cf-connecting-ip; không có → 127.0.0.1 (một xô chung, nghiêng về «quá nhanh»).
- Luật CSS flash nằm ở `lab-adapt.css` (lab không có flash; dải hfs đã chốt cũng ở đó); `lab.css` không sinh lại.
- Ô flash trang sản phẩm hiện theo biến thể đã chọn; chưa chọn size → theo biến thể flash đầu tiên của màu; bấm nút khi
  chưa chọn size → hỏi size («Chọn kích cỡ trước khi mua.»), không mở hộp.
- «Tạm ngưng» trên trang sản phẩm chỉ hiện ở món mà lần trả lời tốt gần nhất có trong đợt (món khác không nói gì); khối
  trang chủ hiện «Tạm ngưng» mỗi khi CRM không trả lời (đúng kế hoạch Task 218: khối flash hiện tạm ngưng khi CRM dừng).
- «Đã mua đủ» nhớ theo phiên trình duyệt (sessionStorage) sau câu `over_limit`; CRM vẫn là nơi chặn thật.
- «Sắp hết · còn n» khi còn ≤ 3 suất hoặc ≤ 10%.
- Sau «Hoàn tất đặt hàng»: trang hiện «Đặt hàng thành công» + mã đơn ngay tại trang giữ suất (mockup không vẽ bước
  này; trang kết quả thường đọc ý định đơn của giỏ, không phải đơn flash).
- Đợt CRM đã qua giờ mở mà vẫn `scheduled` (nhịp mở trễ) → coi là «sắp mở», không bao giờ «đã kết thúc» sớm.
- Đang giữ suất mà khách gõ SĐT khác → trả lại đúng suất đang giữ (không giữ suất thứ hai); trang giữ suất ghi SĐT đã
  giữ. Sau khi đơn đã hoàn tất, lượt mua mới của cùng món thay bản ghi (khách đã thấy trang thành công, đơn nằm ở CRM).
- Khóa mới sau 10 lần gửi không có trả lời (CRM nhận X-Attempt 1–10); hai tab mua cùng lúc: CRM chặn theo giới hạn mỗi
  khách. Giữ như vậy (reviewer ghi «nên cân nhắc»), ghi ở Việc phát hiện thêm.
- Hộp SĐT: điện thoại `k-sheet`, ≥ 760 px `k-dialog` (như mockup); không đóng được khi đang gửi.

## Việc phát hiện thêm
- Hợp đồng CRM có `WebProduct.preview` (M7 Task 261): khóa có quyền xem trước sẽ nhận sản phẩm nháp; website chưa lọc
  trường này. Khóa thường không bao giờ nhận nháp, nên chưa cần; ghi lại cho task M7 bên website.
- Trang giữ suất dùng lại form đặt hàng: «Họ và tên» và «Số điện thoại» chung hàng ở 360–390 (như trang đặt hàng hiện có,
  task 216 đã ghi).

- Hai tab mua cùng món cùng lúc có thể tạo hai khóa (hai lượt gửi CRM); CRM chặn bằng giới hạn mỗi khách. Nếu muốn chặn
  ở website: khóa theo phiên×món trong `crm_flash` (task sau).

## Việc còn lại (theo luật phiên)
- So ảnh code với mockup từng điểm ảnh, agent `design-critic`, `radius-scale.spec.ts`: cần bản dev CRM + cờ flash, làm khi
  đóng mốc cùng lượt chạy e2e (owner 24/11 không chạy Playwright trong lúc làm task).

## E2E viết sẵn, chưa chạy
`tests/e2e/flash-sale.spec.ts` (chạy: `E2E_FLASH=1 CRM_SERVICE_KEY=… npx playwright test -c playwright.crm.config.ts
tests/e2e/flash-sale.spec.ts`, chromium và `CRM_E2E_SUITE=webkit`), mỗi ca ở 390, 1512, 360:
home đang chạy (đồng hồ, thanh đã bán, sắp hết, hết suất, không giỏ nhanh, tên dài 1 dòng, thẻ nổi bật/vuốt ngang); một
món, sắp mở, tạm ngưng; đợt hết giờ khi đang xem → «Đã kết thúc», tải lại → ẩn; trang /flash-sale (đợt sau, không bộ
lọc); trang sản phẩm (ô flash, một nút, không ô số lượng, sắp mở, hết suất, tạm ngưng); hộp SĐT (SĐT sai không gửi, đang
đông 2/5, cùng thân 3 lần, sang trang giữ suất); vừa hết suất/quá nhanh/đủ số lượng; trang giữ suất (đồng hồ chạy, SĐT
khóa, quay lại sản phẩm, tổng 329.000, hoàn tất); hết thời gian giữ suất; cờ bật nhưng state 404 → không hiện gì.

## Reviewer
Agent general-purpose đọc `git diff --cached` và tệp này (không chạy Playwright).

- **Vòng 1: CHƯA ĐẠT.** Phải sửa: (1) `useFlashState` có thể chạy hai vòng hỏi song song (mount trong lúc đang chờ trả
  lời) → thêm cờ `polling`, một vòng duy nhất; (2) e2e: hai nút «Đóng» (đầu hộp và chân hộp) → chọn trong `.sh-f`; (3) đang
  giữ suất mà gõ SĐT khác → bản ghi bị thay, một trình duyệt giữ hai suất → trả lại suất đang giữ, có test mới. Nên sửa:
  (4) trang sản phẩm vẫn gọi `flash/state` (404) khi cờ tắt → `useFlashState(enabled)`, không gọi gì. Nhẹ: trình duyệt nhận
  `84…`/`+84…` như máy chủ (đã sửa). Đạt ngay: một khóa mỗi lượt bấm, X-Attempt tăng, giá flash không vào giỏ, phí ship
  gửi CRM đúng phí khách thấy, suất của phiên khác không đọc/hoàn tất được, khóa dịch vụ chỉ ở máy chủ, chỉ tin
  cf-connecting-ip, «Tôi là con người» ở flash/complete, không log dữ liệu cá nhân, đường Nhanh không đổi.
- **Vòng 2: ĐẠT.** Cờ `polling` đúng (không chạy đôi, khởi động lại khi gắn lại, dừng hẳn sau «off»); cờ tắt không gửi
  yêu cầu nào; hai nút «Đóng» đã tách; suất đang giữ được giữ khi gõ SĐT khác (test mới); quy tắc SĐT trình duyệt = máy chủ.
