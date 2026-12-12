# Task 463 (M5-51) — Website: chiến dịch giảm giá từ CRM

Làn L5 (WEBSITE), sau Task 213 (`d83cd44`). Nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch:
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 463», QĐ33, QĐ41. CRM: Task 452 + 487
(`webCampaigns`, `webCampaign`, luật giá `promotion/webcampaign_price.go`).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`: chiến dịch giảm giá lấy từ CRM, giá trên thẻ sản phẩm, giỏ và báo giá **khớp** giá CRM
tính khi báo giá (Task 212 ghi lệch này ở «Việc phát hiện thêm»); trang `/uu-dai/<slug>-<key>` đọc `webCampaign`;
bộ sưu tập «Siêu ưu đãi»/«Flash sale» theo cờ `clearance` của CRM; đường ghi `campaigns/*` của API admin trong website
trả `410 moved_to_crm` (QĐ41). Đường cũ (Nhanh/fixture) giữ nguyên. Giao diện không đổi.

## Ảnh hưởng

| Tệp | Thay đổi |
|---|---|
| `src/server/crm/campaigns.ts` (mới) | Bản sao `webCampaigns` trong `crm.sqlite` (`crm_state`: `campaigns`, `campaignsEtag`, `campaignsRevision`, `ran:campaigns`), làm mới 60 s theo `ETag` (304 giữ bản sao), một lượt một lúc, lỗi chỉ ghi lý do và chờ 15 s mới hỏi lại (`failed:campaigns`); `toWebsiteCampaign` (CRM → kiểu `Campaign` của website: đích thêm tiền tố `crm-model-`/`crm-cat-`, `status` → `state`, kiểm id/percent 1–99 nguyên/scope/đích/giờ, sai → bỏ); `snapshot()` (rỗng trước lần trả lời đầu); `byKey(linkKey)` (`webCampaign`, nhớ 30 s, 404/nháp → không có, CRM không trả lời → bản sao, không có → `CrmCampaignError`); `byId`; `crmCampaignPath` (slug hiện tại của CRM). |
| `src/server/crm/source.ts` | Runtime giữ `campaigns`; nhịp 15 s gọi cả `campaigns.tick()` (tự chờ đủ 60 s); xuất `campaigns`. |
| `src/server/commerce/service.ts` | `campaignsNow()` = bản sao CRM (crm) hoặc `campaignSnapshot` (đường cũ) cho mọi chỗ tính giá/hiển thị chiến dịch (giá thẻ, `promote` của báo giá bằng bản sao, chữ ký con trỏ danh mục, chương trình hiện ở trang chủ/ưu đãi, «Siêu ưu đãi»/«Flash sale», lọc theo chiến dịch); `flagsNow()`: ở crm chiến dịch luôn bật (QĐ thay chủ shop 1); `campaignByKey(key)` mới cho trang `/uu-dai/[slug]`; banner trang chủ giữ dữ liệu website tới Task 464. |
| `src/app/uu-dai/[slug]/page.tsx` | Đọc qua `readCommerce().campaignByKey` (crm: `webCampaign`); chuyển hướng tới `path` (slug hiện tại của CRM; đường cũ: `campaignPath` như trước). Giao diện không đổi. |
| `src/server/admin/http.ts` | `commerceSource === "crm"` và phương thức khác GET trên `campaigns`, `campaigns/*`, `campaign-targets` → `410 {error:{code:"moved_to_crm"}}`, trước khi đọc thân, sau đăng nhập; GET như cũ. |
| `tests/support/fake-crm.ts` | `state.webCampaigns`; `webCampaigns` (chỉ `scheduled`/`active`, ETag), `webCampaign` (404 nháp/không có); `webQuote` áp chiến dịch như CRM (phạm vi, giá thấp nhất, hòa → id nhỏ, `allowCoupon`; mã chỉ vào nền dòng không chiến dịch hoặc chiến dịch cho dùng mã). |
| `src/server/crm/campaigns.test.ts` (mới) | 22 test (dưới). |

Luật giá không viết lại: website dùng đúng đường cũ `campaignPrograms` → `cheapestProgram` (round(list × (100 − %) /
100), chỉ khi 0 < giá < niêm yết, thấp nhất thắng, hòa → id nhỏ), khớp `CampaignPrice`/`BestCampaign`/`CampaignCovers`
của CRM (đã đọc `apps/crm/internal/modules/promotion/webcampaign_price.go`, `order/webquote.go`: danh mục = một
`category_id` của mẫu, không tính danh mục cha — giống `campaignCovers`).

## Test (vitest, CRM giả)

`src/server/crm/campaigns.test.ts`:
- `toWebsiteCampaign`: đích/trạng thái; từ chối percent 0/100/lẻ, id hỏng, đích hỏng, `all` có đích, `products` không
  đích, scope lạ, hết trước bắt đầu; liên kết slug-key; **bảng làm tròn 200 dòng** `web-campaign-rounding.json` đi qua
  đường giá của website với chiến dịch CRM.
- 30 % trên 2 sản phẩm → thẻ 315.000, báo giá CRM 315.000 (niêm yết 450.000), sản phẩm ngoài phạm vi giữ giá; `webQuote`
  nhận giá niêm yết của bản sao chỉ để so [WB06].
- CRM ngừng sau khi lấy phí → báo giá bằng bản sao cùng giá.
- CRM tạm dừng chiến dịch → trong 60 s không gọi thêm, sau một nhịp hết giảm trên thẻ và báo giá.
- Hết giờ khi CRM ngừng → vẫn hết đúng giờ.
- ETag: 304 giữ bản sao và revision; đổi → revision +1, giá mới; con trỏ danh mục cũ bị từ chối.
- CRM ngừng/thân hỏng/503 → bản sao vẫn phục vụ; chưa có bản sao → không giảm.
- Sau một lần lỗi, không hỏi lại CRM trên mỗi lượt đọc: chờ 15 s.
- Chiến dịch không áp được an toàn → bỏ, ghi id vào log; `scheduled` chưa áp.
- Phạm vi danh mục; hai chiến dịch → thấp nhất; hòa → id nhỏ (thẻ mang giờ kết thúc của chiến dịch id nhỏ); khớp báo giá
  CRM.
- `allowCoupon=false` → mã không áp dòng đó; `true` → áp, chia theo dòng [KM04].
- `PROMO_CAMPAIGNS_ENABLED=0` không giấu chiến dịch CRM.
- «Siêu ưu đãi» = mẫu của chiến dịch `clearance`, «Flash sale» = còn lại; chương trình trang chủ bỏ clearance.
- Trang chiến dịch: đường dẫn slug hiện tại của CRM (tên cũ → chuyển hướng), liệt kê mẫu trong phạm vi; nháp/không có/
  key sai → không có (404); tạm dừng → mở dạng «đã kết thúc», không giá giảm; nhớ 30 s; CRM ngừng → bản sao; không có
  → `CRM_UNAVAILABLE` 503.
- Admin: `campaigns/save|preview|state|delete`, `campaign-targets` (POST, cả thân hỏng) khi crm → 410 `moved_to_crm`, không lưu; GET như cũ; chưa
  đăng nhập → 401; `nhanh`/không đặt → lưu như cũ.
- Đường Nhanh/fixture: test cũ đạt nguyên (`tests/campaign-pricing-commerce.test.ts`, `tests/admin-campaigns.test.ts`,
  `tests/campaign-link.test.ts`, `tests/campaigns.test.ts`).

Kiểm đột biến (sửa tay rồi trả lại): bỏ «crm luôn bật» → 11 test đỏ; `allowCoupon` luôn true → 1 đỏ; bỏ 410 → 1 đỏ;
lọc chiến dịch không qua `byId` → 2 đỏ.

## Bằng chứng

```
$ npx vitest run src/server/crm/campaigns.test.ts
 Tests  22 passed (22)
$ npx vitest run src/server/crm tests/campaign-link.test.ts tests/campaign-pricing-commerce.test.ts tests/admin-campaigns.test.ts tests/campaigns.test.ts tests/admin.test.ts tests/catalog.test.ts
 Test Files  17 passed (17)   Tests  285 passed (285)
$ npm run typecheck   → tsc --noEmit (sạch)
$ npm run lint        → Checked 431 files … No fixes applied.
$ npm test
crm-contract --check: ok
 Test Files  91 passed (91)   Tests  762 passed (762)
```

## Quyết định thay chủ shop

1. **Ở chế độ crm, chiến dịch CRM luôn tính vào giá** dù `PROMO_CAMPAIGNS_ENABLED` tắt: báo giá CRM áp chiến dịch đang
   chạy không cần cờ của website, nên website phải hiện cùng giá. Cờ vẫn điều khiển menu «Ưu đãi», trang `/uu-dai` và
   banner (không đổi giao diện) → khi bật crm nên giữ `PROMO_CAMPAIGNS_ENABLED=1`. Cờ chỉ áp
   cho trang danh sách `/uu-dai`; trang từng chiến dịch `/uu-dai/<slug>-<key>` ở crm mở theo CRM (cờ tắt vẫn mở; đường cũ
   404 như trước). Dễ đảo: `flagsNow()`, `campaignByKey`.
2. **Bản sao chiến dịch**: chưa có lần trả lời đầu → không giảm (thẻ có thể cao hơn báo giá CRM, không bao giờ thấp hơn
   do bịa); CRM ngừng → giữ bản sao, giờ bắt đầu/kết thúc vẫn tính tại chỗ. Chiến dịch bị tạm dừng đúng lúc CRM ngừng
   thì thẻ còn giá giảm tới khi CRM trả lời; báo giá CRM luôn thắng, đơn vào hàng đợi thì CRM tính lại (`priceReview`).
3. **Chuyển hướng tên cũ giữ `redirect()` của Next (307) như hiện nay**, không đổi sang 301 như chữ trong kế hoạch: «website
   hiển thị như cũ»; đổi sang `permanentRedirect` là một dòng nếu chủ shop muốn.
4. **410 cho mọi phương thức ghi** trên `campaigns/*` (cả `preview`, vì nó là bước của màn sửa) và `campaign-targets`;
   GET đọc dữ liệu cũ của website như trước (QĐ41 chỉ chặn ghi). Admin không sửa: lỗi 410 hiện theo cách admin hiện lỗi lạ.
5. **Trang chiến dịch khi CRM không trả lời và chiến dịch không có trong bản sao** (tạm dừng/đã hết) → 503 (trang lỗi có
   sẵn), không 404, để không nói sai «không có chương trình».
6. Mục chiến dịch không hợp lệ trong danh sách CRM bị bỏ (fail-closed), log chỉ id chiến dịch.

## Việc phát hiện thêm

- Mẫu có danh mục CRM không nằm trong phân loại web → website gán `crm-cat-0`, chiến dịch theo danh mục không hiện giá
  giảm trên thẻ nhưng CRM vẫn áp khi báo giá (khách thấy rẻ hơn lúc thanh toán). Hiếm (danh mục bị xóa); sửa bằng cách giữ
  id danh mục thô trong `mapping.ts` nếu cần.
- Banner trang chủ loại «chiến dịch» ở chế độ crm còn đọc chiến dịch của website → Task 464.
- Dòng báo giá CRM vẫn không mang tên chiến dịch (Task 212 quyết định 14); có thể lấy tên từ bản sao nếu sau này cần.
- Kế hoạch ghi «giá chiến dịch CRM trả trong sản phẩm (M5-07)»; CRM thật không trả (hợp đồng `webCampaigns` mô tả
  website tự tính theo cùng luật) → làm theo hợp đồng.

## E2E viết sẵn, chưa chạy

Không thêm spec mới: môi trường e2e với CRM (`COMMERCE_SOURCE=crm`, máy CRM giả/thật, cổng 4185) là Task 218; máy chủ
website gọi CRM nên trình duyệt không giả được. Vùng tiền (giá, báo giá) → lúc đóng mốc chạy **đủ ba bộ** (chủ shop
24/11): `npx playwright test`, `npx playwright test -c playwright.promo.config.ts`,
`npx playwright test -c playwright.webkit.config.ts`; spec đụng tới (đường fixture, không đổi):
`tests/e2e-promo/campaign-link.spec.ts`, `tests/e2e-promo/promotions.spec.ts`, `tests/e2e/responsive.spec.ts`,
`tests/e2e/engagement.spec.ts`. Ca cho Task 218: thẻ = giỏ = báo giá với chiến dịch CRM 30 %; tạm dừng ở CRM → hết giảm
sau ≤ ~105 s (60 s bản sao + nhịp 15 s + bộ đệm 30 s của CRM nếu sự kiện `promotion.web_campaign.changed` không xóa sớm); `/uu-dai/<tên cũ>-<key>` chuyển tới tên mới; nháp → 404; «Siêu ưu đãi» theo `clearance`.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, kế hoạch QĐ41, mã CRM thật `webcampaign_price.go`,
`webquote.go`, `webcatalog.go`, `openapi.yaml`; chạy tsc và vitest 270/270; không sửa tệp, không chạy e2e).
**Lượt 1 — KẾT LUẬN: ĐẠT**, không mục [phải sửa]:

1. [ghi chú] Luật giá khớp CRM: làm tròn, 0 < giá < niêm yết, thấp nhất/hòa theo id (chuỗi chữ thường), khung giờ, một
   danh mục của mẫu, tiền tố id, `allowCoupon` (`applyWebCoupon`); bảng 200 dòng trùng byte với tệp CRM.
2. [ghi chú] Đường Nhanh/fixture không đổi (đối chiếu từng chỗ thay, cả `validAtCommit`); crm không có đường tính tiền
   sai (đặt hàng dùng `meta` đã lưu, CRM tính lại đơn hàng đợi).
3. [nên sửa] Không giãn nhịp khi CRM lỗi → mỗi lượt đọc gọi lại CRM, lũ log → **đã sửa**: `failed:campaigns`, chờ 15 s;
   test «after a failure … only 15 s later».
4. [nên sửa] Test hòa giá không phân biệt bên thắng → **đã sửa**: hai chiến dịch hòa khác giờ kết thúc, kiểm `saleEndsAt`.
5. [ghi chú] Thiếu ca 410 cho `campaign-targets` POST → **đã thêm**.
6. [ghi chú] Độ trễ thật tới ~105 s (bộ đệm 30 s của CRM) → **đã sửa chữ** ca Task 218.
7. [ghi chú] Trang từng chiến dịch ở crm không xét `PROMO_CAMPAIGNS_ENABLED` → **đã ghi rõ** ở quyết định 1.
8. [ghi chú] `byId` theo bộ nhớ trang 30 s: trang chiến dịch tạm dừng/đã hết có thể liệt kê 0 mẫu nếu bộ nhớ hết hạn
   giữa hai lần đọc (biên 30 s), không ảnh hưởng tiền — giữ.
9. [ghi chú] Banner trang chủ ở crm còn trỏ chiến dịch của website → Task 464 (đã ghi).
10. [ghi chú] CRM giả chọn chiến dịch theo `status` test đặt, không theo giờ; khớp CRM thật dựa vào bảng làm tròn chung.

Sau khi sửa 3–5: typecheck, lint sạch; `npm test` 91 tệp / 762 test đạt.
