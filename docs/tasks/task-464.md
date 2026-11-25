# Task 464 (M5-52) — Website: banner và bộ phối từ CRM

Làn L5 (WEBSITE), sau Task 463 (`484f402`). Nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch:
`docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` mục «Task 464», QĐ41. CRM: Task 453, 454, 488
(`webHomeBanners`, `webHomeLooks`, `webLook`; đã đọc `apps/crm/internal/httpapi/web/{banners,looks}.go`).

## Mục tiêu

Khi `COMMERCE_SOURCE=crm`: banner trang chủ và bộ phối («Hôm nay mặc gì?», trang `/bo-phoi/<tên>-<8 hex>`) đọc từ CRM
qua bản sao cục bộ làm mới theo `ETag`; CRM ngừng vẫn hiện bản sao; bộ trang chủ bị ẩn vẫn báo Telegram; đường ghi
`banners/*`, `looks/*` của API admin trong website trả `410 moved_to_crm` (QĐ41). Đường cũ (Nhanh/fixture) nguyên vẹn.
Giao diện không đổi: cùng thành phần, cùng bộ dựng (`explainBanners`, `explainLooks`), chỉ đổi nguồn danh sách.

## Ảnh hưởng

| Tệp | Thay đổi |
|---|---|
| `src/server/crm/content.ts` (mới) | Ba bản sao trong `crm.sqlite` (`crm_state` `content:<tên>`, `…:etag`, `ran:…`, `failed:…`): `banners` (`webHomeBanners`), `homeLooks` (`webHomeLooks?home=true`: bộ trang chủ + bộ bị ẩn), `linkLooks` (`home=false`: mọi bộ mở bằng link). Mỗi danh sách 60 s một lần, 304 giữ bản sao, một lượt một lúc, lỗi → chờ 15 s. `toWebsiteBanner` / `toWebsiteLook`: đổi sang kiểu `Banner`/`Look` của website (id thêm tiền tố `crm-model-`/`crm-cat-`, chiến dịch giữ uuid CRM như Task 463), kiểm bằng chính `bannerSchema`/`lookSchema` (hỏng → bỏ, ghi id vào log); ảnh banner chỉ nhận `https`, bộ dựng hỏi ảnh qua id tạo ở đây; ảnh bộ phối = bản rộng nhất `https` (cùng URL ảnh sản phẩm trong thư viện, `bestPhotoUrl`), không có → dấu `crm-file:` để bộ ẩn «photo-missing». `explainCrmLooks` gắn dòng người mẫu của CRM. `lookByKey`: bản sao, trượt → `webLook` (nhớ 30 s, 404 → không có; CRM không trả lời → `CrmContentError`). |
| `src/server/crm/mapping.ts` | Tách `bestPhotoUrl(variants)` (cùng luật chọn ảnh của thư viện sản phẩm), không đổi hành vi. |
| `src/server/crm/source.ts` | Runtime giữ `content`; nhịp 15 s gọi `content.tick()`; xuất `content`. |
| `src/server/commerce/service.ts` | `homeBanners`: crm → bản sao CRM (null trước lần trả lời đầu → trang chủ giữ banner dựng sẵn), ảnh qua URL CRM, chiến dịch từ bản sao CRM (`flagsNow`/`campaignsNow` của Task 463; đường cũ y như trước). `homeLooks`: crm → bản sao, ≤ 6, báo Telegram cả lý do ẩn của CRM lẫn bộ CRM hiện mà danh mục website chưa có. `lookByLink(slug)` mới (cả hai nguồn; crm: CRM ngừng và bộ không có trong bản sao → `CommerceError CRM_UNAVAILABLE` 503). `lookById`: crm → bản sao link. |
| `src/app/bo-phoi/[slug]/page.tsx` | Tìm bộ qua `readCommerce().lookByLink` thay cho đọc thẳng `commerce.sqlite`; giao diện, chuyển hướng tên cũ, «tạm hết» giữ nguyên. |
| `src/server/looks/watch.ts` | Nhận `Pick<Look,"id"\|"name">` và câu chỉ chỗ sửa (`LOOK_FIX_CRM`: «Vào CRM → Website → Bộ phối…»); mặc định như cũ. |
| `src/server/admin/http.ts` | `commerceSource === "crm"` và phương thức khác GET trên `banners`, `banners/*`, `looks`, `looks/*` → `410 {error:{code:"moved_to_crm"}}` trước khi đọc thân, sau đăng nhập; GET như cũ. |
| `src/server/crm/files-origin.ts` (mới), `next.config.ts`, `src/server/security/csp.ts`, `.env.example` | `CRM_FILES_ORIGIN` (chỉ gốc `https://`): thêm vào `images.remotePatterns` (lúc build, ảnh sản phẩm/bộ phối qua next/image — việc Task 211 để lại) và `img-src` của CSP trang (lúc chạy, ảnh banner là `<picture>` thường). Không đặt → không đổi gì. |
| `tests/support/fake-crm.ts` | `state.webBanners` (bật + trong giờ), `state.webLooks` (giờ, lý do ẩn do test đặt), `webHomeBanners`, `webHomeLooks`, `webLook` có ETag/404. |
| `contracts/crm-openapi.yaml`, `src/server/crm/contracts.gen.ts` | Commit riêng trước: đồng bộ hợp đồng CRM mới (Task 490 thêm `shippingChoice` tùy chọn, 2 mã lỗi) — `crm-contract --check` đỏ trên `main` CRM hiện tại; không đổi hành vi. |

`/anh-banner/<tệp>` cũ giữ nguyên (phục vụ tệp đang có tới M5-39). `app/page.tsx` không phải sửa: trang chủ đã gọi
`api.homeBanners`/`api.homeLooks`, nguồn đổi bên trong.

## Test (vitest, CRM giả) — `src/server/crm/content.test.ts`, 17 test

- `toWebsiteBanner`: tiền tố id, ảnh https của CRM, giờ chuẩn ISO; từ chối id hỏng, ảnh `http:`/`javascript:`, ảnh thiếu
  link, campaign/category thiếu đích, ghim 4 món, chữ quá dài, theme lạ, giờ ngược.
- `toWebsiteLook`: tiền tố, ảnh = URL thư viện sản phẩm, dòng người mẫu; không ảnh https → `crm-file:`; từ chối id/tên/
  món (0, trùng, chấm 120 %)/danh mục hỏng.
- 8 banner, 1 ngoài giờ → hiện 7 đúng thứ tự; banner ảnh dùng ảnh CRM, chạm mở sản phẩm; banner sản phẩm lấy giá danh
  mục, món ghim đứng đầu.
- Banner chiến dịch theo bản sao chiến dịch CRM (−30 %, 315.000/450.000); banner danh mục theo danh mục CRM.
- Trước lần trả lời đầu → `null` (giữ khối dựng sẵn), danh sách cũ trong `commerce.sqlite` không hiện ở crm.
- 10 bộ, 6 trang chủ → trang chủ 6 đúng thứ tự, dòng người mẫu CRM; bộ không lên trang chủ mở bằng link, tên cũ vẫn
  tìm thấy, key sai/không có key → không có.
- Bộ mới sau bản sao → `webLook` mở ngay; bộ không có → 404, nhớ 30 s.
- CRM ngừng → banner, bộ trang chủ, trang bộ trong bản sao vẫn hiện; bộ ngoài bản sao → `CRM_UNAVAILABLE`.
- ETag: 304 giữ bản sao, chưa tới hạn không gọi, đổi hiện sau một nhịp, lỗi → chờ 15 s.
- Thân hỏng giữ bản sao; banner/bộ không dùng được bị bỏ, phần còn lại hiện.
- Hết giờ khi CRM ngừng → vẫn tắt đúng giờ.
- Telegram: lý do ẩn của CRM (hết hàng, món ngừng bán, tên món từ CRM) và bộ CRM hiện mà danh mục website chưa có;
  bộ tắt im lặng; câu chỉ vào CRM; 12 giờ một lần.
- Đường fixture: `homeBanners`/`homeLooks`/`lookByLink`/`lookById` đọc `commerce.sqlite` như cũ.
- Admin: `banners/save|preview|upload` (cả thân hỏng), `looks/save|preview` khi crm → 410, GET như cũ, chưa đăng nhập →
  401; `nhanh`/không đặt → lưu như cũ.
- `CRM_FILES_ORIGIN`: chỉ gốc https trần; CSP `img-src` có/không có máy chủ tệp CRM.

Kiểm đột biến (sửa tạm rồi trả lại): bỏ 410 → 1 đỏ; homeLooks đọc nguồn cũ → 6 đỏ; bỏ dòng người mẫu → 1 đỏ; bỏ kiểm
https → 2 đỏ; bỏ «bản sao trước» → 1 đỏ; bỏ lý do ẩn của CRM khỏi Telegram → 1 đỏ; bỏ câu «Vào CRM» → 1 đỏ; bỏ chờ
15 s → 1 đỏ.

## Bằng chứng

```
$ npx vitest run src/server/crm/content.test.ts
 Tests  17 passed (17)
$ npm run typecheck   → tsc --noEmit (sạch)
$ npm run lint        → Checked 434 files … No fixes applied.
$ npm test
 Test Files  92 passed (92)   Tests  779 passed (779)     (crm-contract --check: ok)
```

## Quyết định thay chủ shop

1. **Không tính lại phía website việc CRM đã lọc**: CRM chỉ gửi banner/bộ đang hiện; website vẫn chạy bộ dựng cũ (giờ,
   mẫu còn bán, còn hàng, ảnh) trên danh mục của mình nên một món website chưa có thì bộ vẫn ẩn — an toàn, giống cũ.
2. **Bộ phối CRM hiện mà website ẩn cũng báo Telegram** (ngoài 3 lý do CRM gửi), như `watch.ts` cũ báo theo danh mục
   website; câu chỉ chỗ sửa đổi thành «Vào CRM → Website → Bộ phối» (tin cho nhân viên, không phải shopper).
3. **Trang `/bo-phoi` khi CRM ngừng và bộ không có trong bản sao → 503** (trang lỗi chung), không 404, như trang chiến
   dịch Task 463: không khẳng định bộ đã xóa khi chưa hỏi được CRM.
4. **`CRM_FILES_ORIGIN` mới** (một biến, chỉ gốc https), không đặt → không đổi gì; tên miền thật điền đêm mở.
5. **Đồng bộ hợp đồng CRM thành commit riêng** (như `43f8f5e`) vì `npm test` đỏ với CRM `main` mới (Task 490).

## Việc phát hiện thêm

- **Tiêu đề `<title>` trang bộ phối khi tiêu đề trống:** CRM gửi `title` đã điền tên các món khi nhân viên để trống, nên
  ở crm `<title>`/og là «Váy …, quần …» thay vì «Bộ phối <dịp>» như cũ (thân trang giống hệt). Muốn giữ y cũ cần CRM gửi
  thêm cờ «tiêu đề tự động» (thêm trường, oasdiff chỉ thêm) — để Task 218/chủ shop quyết.
- **So ảnh chụp 390/1512 trang chủ và `/bo-phoi` với nguồn cũ** (kế hoạch đòi chênh = 0 ngoài URL ảnh) cần chạy app +
  trình duyệt với CRM: chưa làm (luật 24/11 không chạy Playwright), làm ở Task 218/đóng mốc.
- Ảnh banner cũ trong `banner-images/` phải được Task 466/467 chuyển sang kho tệp CRM trước khi bật crm, nếu không trang
  chủ chỉ còn banner sản phẩm.

## E2E viết sẵn, chưa chạy

Không thêm spec mới: môi trường e2e với CRM (`COMMERCE_SOURCE=crm`, CRM giả/thật, cổng 4185) là Task 218; máy chủ
website gọi CRM nên trình duyệt không giả được. Lúc đóng mốc chạy (đường fixture, không đổi, lọc theo tệp):
`npx playwright test tests/e2e/home-banners.spec.ts tests/e2e/home-looks.spec.ts tests/e2e/look-page.spec.ts
tests/e2e/home-design.spec.ts`. Ca cho Task 218 với CRM: 8 banner/1 ngoài giờ → 7; 6 bộ trang chủ; bộ không lên trang
chủ mở bằng link; CRM ngừng → bản sao; chụp 390/1512 so nguồn cũ.

## Reviewer

Agent `general-purpose` (đọc `git diff --cached`, tệp task, kế hoạch QĐ41, hợp đồng, mã CRM thật
`apps/crm/internal/httpapi/web/{banners,looks}.go`, `internal/modules/content/look_rules.go`; chạy vitest).
**Lượt 1 — KẾT LUẬN: CHƯA ĐẠT**: chặn — CRM gửi tiêu đề tự động (tên các món, không giới hạn) khi nhân viên để trống;
> 60 ký tự thì `lookSchema` từ chối → bộ biến mất khỏi trang chủ, không báo Telegram, `/bo-phoi` 404. Nhỏ: phần tử `null`
trong `photo.variants` làm sập trang chủ; bộ nhớ 200 trang xóa sạch khi đầy; ảnh banner chưa đối chiếu
`CRM_FILES_ORIGIN` (giữ: chỉ https, không phải lỗ bảo mật).
**Sửa:** tiêu đề > 60 → `""` để website tự dựng `autoTitle` như đường cũ (test `toWebsiteLook` và bộ trang chủ số 3;
đột biến bỏ giới hạn → 2 đỏ); lọc phần tử ảnh hỏng (test); bộ nhớ đầy chỉ bỏ mục cũ nhất.
**Lượt 2 — KẾT LUẬN: ĐẠT** (tái hiện 77 ký tự giờ trả bộ hợp lệ; 17/17 test; không đụng đường cũ, 410, Telegram).
Sau sửa: `npm test` 92 tệp / 779 test xanh, typecheck và lint sạch.
