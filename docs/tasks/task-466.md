# Task 466 (M5-54): Website: xuất dữ liệu admin để nhập vào CRM

Nhánh `crm/m5`, worktree `apps/storefront-crm`. Kế hoạch: `docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md`
mục «Task 466», QĐ42 (website xuất tệp JSON + ảnh banner, CRM nhập bằng lệnh của Task 467), QĐ35, Task 450 (kiểm kê
admin). Dùng `crm-id-map.json` của Task 215 (59f263b). Phần nhập vào CRM là Task 467 — không làm ở đây.

## Mục tiêu

`scripts/export-admin-data-for-crm.ts` — chỉ đọc dữ liệu của chính website, không gọi Nhanh, không gọi CRM, không ghi
gì vào thư mục dữ liệu:

```
node scripts/export-admin-data-for-crm.ts --out-dir <ngoài repo> [--data-dir .fixture-data] [--map <crm-id-map.json>] [--nhanh-dir <thư mục nhanh.sqlite>]
```

- Nguồn: `commerce.sqlite` (`discount_campaigns`, `home_banners`, `home_looks`), `banner-images/`, `feedback.sqlite`,
  `birthday.sqlite` (`birthdays` + **chỉ** dòng `kv` `settings`; không đọc cặp token Zalo, khóa, hàng đợi),
  `admin.sqlite` (`admin_settings.checkoutPause`), `carrier-settings.json`, SĐT có đơn web đã giao
  (`src/server/birthday/delivered.ts`, dùng nguyên hàm của website), `nhanh.sqlite` (ảnh sản phẩm, cây danh mục).
- Đầu ra `<out-dir>/admin-export-<giờ>/` quyền `0700`, tệp `0600`:
  - `data.json` (`version: 1`): `campaigns`, `banners {revision, items[position]}`, `looks {revision, items[position]}`,
    `feedback`, `birthdays {declinedLeftOut, profiles}`, `giftSettings`, `checkoutPause`, `carriers`, `idMapGeneratedAt`.
  - `unmatched.json`: mọi bản ghi không đưa vào `data.json`, kèm lý do và bản ghi gốc.
  - `banner-images/<id>.webp`: ảnh cỡ lớn của banner ảnh được xuất.
- Đổi mã: sản phẩm `nhanh-model-<id>` → id CRM theo `products` của bảng; ảnh người mẫu của bộ phối (URL ảnh Nhanh) →
  `{productId, imagePosition}` (thứ tự ảnh của mẫu trong Nhanh, ảnh đại diện = 0), ảnh riêng của một SKU →
  `{productId, variantId, imagePosition}`; danh mục `nhanh-cat-<id>` → `{nhanhId, path: ["Áo","Áo sơ mi"]}`; hãng Nhanh
  2/26/29 → `vtp`/`best`/`spx`.
- In số dòng từng loại (chỉ số đếm, không SĐT/tên/nội dung).

## Ảnh hưởng

- Shopper: không đổi gì (chỉ thêm một script và test; không sửa `src/`). Không tiền/đơn, không giao diện, không cần mockup.
- Dữ liệu: không ghi. Script đọc **bản chép** các tệp SQLite (kèm `-wal`) trong thư mục `.work` bên trong thư mục xuất
  (0700) rồi xóa; mở SQLite chỉ đọc ngay trên tệp gốc vẫn để lại `-shm`/`-wal` cạnh nó (test bắt được ở lần chạy đầu).

## Test

`scripts/export-admin-data-for-crm.test.ts` (14, dữ liệu mẫu tạo bằng chính các store của website: `saveCampaign`,
`setCampaignState`, `saveBanners`, `saveLooks`, `createFeedback().submit`, `openBirthdays().save/decline/saveSettings`,
`setCheckoutPause`, `saveCarrierSettings`):

- **Mẫu 3 chiến dịch, 8 banner (2 ảnh, một có ảnh điện thoại), 10 bộ phối, 20 góp ý, 30 sinh nhật (+1 từ chối)** → đúng
  số; dòng in đúng từng chữ; vị trí banner/bộ phối giữ; chiến dịch theo sản phẩm/danh mục đổi mã đúng, trạng thái giữ.
- **Bộ phối có sản phẩm không có trong bảng chuyển mã → `unmatched.json`** (lý do nêu `nhanh-model-106`), không xuất nửa.
- **Ảnh người mẫu là URL Nhanh → `{productId, imagePosition}`**; ảnh của SKU → thêm `variantId`; ảnh không phải của món
  nào trong bộ → `unmatched`.
- **Tệp nguồn không đổi**: sha256 mọi tệp trong thư mục dữ liệu trước = sau, không thêm tệp nào (`-shm`, `-wal`).
- **Token Zalo không có trong `data.json`/`unmatched.json`** (token lưu trước `settings` để một lần đọc "dòng kv bất kỳ"
  sẽ lộ); mã dừng nhận tin chỉ ở dạng sha256; `client_hash` của góp ý không xuất; dòng in không có SĐT/tên/góp ý.
- 2 SĐT có đơn web `Delivered` → `legacyDelivered: true` đúng 2 (đơn `Canceled` không tính).
- Xuất hai lần → `data.json` như nhau (trừ giờ); trùng tên thư mục → từ chối. Thư mục xuất trong repo hay trong thư mục
  dữ liệu → từ chối; thiếu bảng hay bảng sai → từ chối; thiếu `nhanh.sqlite` → từ chối; thư mục `.work` đã xóa.
- Thư mục dữ liệu trống → mặc định (`giftSettings.saved=false` + mặc định, `checkoutPause {paused:false}`,
  `carriers {configured:false}`); bản chép `DEFAULT_GIFT_SETTINGS` = bản trong `src/server/birthday/rules.ts`.
- `buildExport`: chiến dịch có đích không khớp → `unmatched`, banner trỏ tới nó cũng `unmatched` ("is in unmatched.json");
  thiếu ảnh banner, danh mục lạ, hãng lạ (5), cài đặt quà sai (mệnh giá 5.000 < 10.000) → từng mục có lý do.
- Thêm ở vòng sửa: sinh nhật bị loại (thiếu ngày) và chiến dịch bị loại → `unmatched.json` không có mã dừng thô, không
  có email nhân viên (`createdBy`); hãng chưa chọn nhưng có hãng ưu tiên → giữ `preferred` và `revision`; danh mục có cha
  Nhanh đã xóa hay tự làm cha → lên cấp đầu như website, vòng cha A↔B → `unmatched`; thư mục dữ liệu không có → từ chối;
  thư mục xuất trong worktree khác của repo (`git worktree list`, có `apps/storefront`) → từ chối; cùng thư mục viết dạng
  Unicode khác (NFC/NFD, "Thời trang") → vẫn từ chối; payload chiến dịch hỏng → lỗi và **không còn thư mục xuất nào**.
- Kiểm đột biến (9): cho xuất nửa bản ghi, đọc tệp gốc tại chỗ, đọc mọi dòng `kv`, mã dừng thô, bỏ `delivered`, sai vị
  trí ảnh, bỏ chặn thư mục trong dữ liệu, giữ `.work`, banner trỏ chiến dịch `unmatched` → **9/9 đỏ** (đột biến `kv` sống
  ở vòng đầu → sửa fixture). Vòng sửa: bỏ chuẩn hóa NFC, bản ghi sinh nhật thô, email chiến dịch, bỏ danh sách worktree,
  bỏ kiểm thư mục dữ liệu, giữ thư mục hỏng, luật cha cũ, bỏ `preferred` → **8/8 đỏ**. Mã đã trả về như cũ.

## Bằng chứng

```
$ npm run typecheck   → tsc --noEmit (không lỗi; tsc có kiểm 2 tệp mới)
$ npm run lint        → Checked 440 files in 65ms. No fixes applied.   (biome chỉ quét src, tests — như Task 215)
$ npm test            → crm-contract --check: ok; Test Files 97 passed (97); Tests 848 passed (848)
$ npx vitest run scripts/export-admin-data-for-crm.test.ts → Tests 14 passed (14)
```

Chạy thật bằng `node` trên **bản sao** dữ liệu dev (chép vào scratchpad, bản gốc không đụng). Bảng chuyển mã dựng bằng
`buildIdMap` của Task 215 với danh mục CRM mô phỏng 1:1 từ `nhanh.sqlite` (CRM dev 4190 không chạy): 277 mẫu, 1823 SKU.

1. `apps/storefront/.nhanh-live-data` (bản 28/10, chưa có dữ liệu admin):
```
Campaigns: 0 exported, 0 unmatched … Web carriers: never set (every carrier)
SOURCE UNCHANGED   (shasum mọi tệp trước = sau)
$ … --out-dir .          → --out-dir must be outside the repository and the data folder … (exit 1)
$ … (không --out-dir)    → usage: … (exit 2)
```
2. `apps/storefront-nhanh/.dev-data` (dữ liệu admin dev 29/10–03/11, sản phẩm từ `catalog.json` cố định) + `nhanh.sqlite` ở 1:
```
Campaigns: 1 exported, 0 unmatched            (đang enabled → Task 467 nhập ở paused)
Banners: 3 exported, 0 unmatched, 0 pictures   (danh sách lưu không có banner ảnh; 8 tệp ảnh cũ không được tham chiếu)
Looks: 0 exported, 5 unmatched                 (5× ảnh không phải ảnh Nhanh của các món; 2× sản phẩm không có trong bảng —
                                               bộ phối dev tạo trên danh mục cố định, không phải bản Nhanh này: đúng hành vi)
Feedback 0, Birthdays 0, Gift settings never saved, Web-order pause open, Web carriers never set
SOURCE UNCHANGED; thư mục xuất drwx------, data.json/unmatched.json -rw-------
```
Chạy lại sau vòng sửa (bản sao 2): cùng số, `SOURCE UNCHANGED`. `--out-dir ".../apps/storefront/tmpx"` → từ chối, không
tạo gì. (Trước khi sửa NFC, lệnh này đã **tạo nhầm** `apps/storefront/tmpx/admin-export-…` chứa dữ liệu dev của bản sao —
đã xóa ngay đúng thư mục đó; `git status` của `apps/storefront` sạch.)
Số thật chỉ có trên máy chủ (đêm mở, M7).

## Quyết định thay chủ shop

1. **Một tham chiếu không khớp → cả bản ghi vào `unmatched.json`** (không xuất nửa): chiến dịch không bao giờ hẹp lại,
   bộ phối không mất món mà không ai thấy. Banner trỏ chiến dịch bị loại cũng bị loại. Sửa bảng/dữ liệu rồi xuất lại.
2. **Danh mục đi bằng mã Nhanh + đường tên** (`crm-id-map.json` của Task 215 không có danh mục, CRM không giữ mã Nhanh của
   danh mục): Task 467 tìm theo tên trong CRM. Danh mục không có trong `nhanh.sqlite` → `unmatched`.
3. **`imagePosition`** = vị trí ảnh trong danh sách ảnh của mẫu trên Nhanh (ảnh đại diện 0, rồi `others`); ảnh chỉ có ở
   một SKU → thêm `variantId` (CRM) và vị trí trong ảnh của SKU đó. Ảnh chỉ tìm trong các món của chính bộ phối (như
   `explainLooks` của website).
4. **Góp ý: không xuất `client_hash`** — trên website nó là sha256 thẳng của địa chỉ IP (đảo ngược được); khóa tự nhiên
   cho lần nhập thứ hai là `id` góp ý (uuid) thay cho `(created_at, client_hash)` kế hoạch ghi ở Task 467. Hàng đợi góp ý
   chế độ CRM (`crm_outbox`) không xuất: website tự gửi.
5. **Sinh nhật**: chỉ dòng `saved`; dòng "từ chối" không xuất, đếm ở `declinedLeftOut`. Mã dừng nhận tin chỉ xuất
   `stopTokenSha256` (CRM giữ băm; link cũ vẫn dùng được nếu Task 467/468 băm sha256). `legacyDelivered` = SĐT có đơn web
   đã giao theo đúng hàm `deliveredPhones` của website. Mã quà đã phát đi bằng `export-birthday-codes.ts` (Task 213), không ở đây.
6. **Không xuất** `createdBy`/`updatedBy` của chiến dịch (email nhân viên; CRM nhập bằng tài khoản hệ thống); giữ `by` của
   tạm dừng nhận đơn và hãng (màn CRM hiện "ai").
7. **Đọc từ bản chép** trong `.work` (thư mục xuất 0700, xóa ngay sau khi đọc; lỗi giữa chừng → xóa cả thư mục xuất).
   Chạy khi website dừng hoặc trên bản sao, để các tệp cùng một thời điểm.
8. Script tự chứa như Task 215; `checkMap` (Task 215) và `deliveredPhones` nạp bằng `import()` theo URL `.ts` (Node chạy
   thẳng, tsc vẫn kiểm kiểu qua `typeof import(...)`). `--out-dir` bắt buộc, ngoài repo và ngoài thư mục dữ liệu (so theo
   realpath, cùng dạng Unicode NFC) và ngoài mọi worktree của repo (`git worktree list`; máy không có git → các thư mục
   cha có `.git`); thư mục dữ liệu phải tồn tại; thư mục cùng tên đã có → từ chối.
9. **Chép SQLite có kiểm**: so kích thước + mtime của tệp và `-wal` trước/sau khi chép; lệch → dừng ("stop the website or
   export from a copy"), không xuất bản cũ hay rách.
10. **Danh mục theo luật website**: cha Nhanh không còn hay chính nó → cấp đầu (`nhanh-projection.ts`); chỉ vòng cha mới
   `unmatched`. **Hãng**: chưa chọn (`enabled: null`) vẫn mang `preferred` và `revision`.

## Việc phát hiện thêm

- **Task 467 cần đổi khóa tự nhiên của góp ý** sang `id` (xem quyết định 4) và **tìm danh mục theo đường tên**
  (quyết định 2); `imagePosition` cần khớp cách CRM lưu ảnh sản phẩm nhập từ Nhanh — ghi cho Task 467.
- Ảnh banner: website chỉ giữ bản WebP rộng 2400 (bản gốc bỏ khi tải lên) — "ảnh gốc" của kế hoạch là bản này.
- Dev data `storefront-nhanh/.dev-data` có 8 tệp ảnh banner không còn được danh sách banner dùng (không xuất).
- **Task 467**: chiến dịch theo danh mục trên website chỉ áp đúng danh mục đó, không áp danh mục con (`campaignCovers`);
  lệnh nhập phải giữ luật này và từ chối khi một đường tên khớp nhiều danh mục CRM, kẻo giảm giá rộng ra (reviewer).
- `tests/rate-limit.test.ts` «allows 60 quotes a minute» đỏ một lần khi cả bộ chạy chậm (21 s), chạy riêng 3/3 xanh,
  cả bộ chạy lại xanh: chập chờn theo thời gian, không liên quan task này.
- `biome lint` của dự án không quét `scripts/` (như các script Task 215): script chỉ được tsc kiểm.

## E2E viết sẵn, chưa chạy

Không có: task chỉ thêm một script dòng lệnh, không có trang hay API nào cho trình duyệt (kế hoạch không đòi e2e).

## Reviewer

Agent general-purpose, đọc `git diff --cached` và tệp này.

- **Vòng 1: CHƯA ĐẠT.** (1) [chặn] bản ghi sinh nhật bị loại mang `stop_token` thô vào `unmatched.json`. Nhỏ: (2) email
  nhân viên của chiến dịch trong `unmatched.json`; (3) hãng `enabled: null` mất `preferred`, thiếu `revision`; (4) luật cha
  danh mục khác website; (5) `--data-dir` gõ sai ra bản xuất rỗng; (6) chép SQLite lúc đang ghi có thể ra bản cũ; (7) không
  chặn worktree chính `apps/storefront`; (8) test cài đặt quà không chứng minh điều nó ghi; (9) câu trong tệp task chưa có
  test / sai; (10) ghi cho Task 467: chiến dịch theo danh mục không áp danh mục con. → Sửa (1)–(9), (10) ghi ở «Việc phát
  hiện thêm». Khi kiểm (7) bằng tay phát hiện thêm lỗi NFC/NFD (đã sửa, có test).
- **Vòng 2: ĐẠT.** Chín chỗ sửa đúng, test chứng minh được. Nhỏ, không chặn: chưa có test cho kiểm kích thước/mtime khi chép;
  thư mục `nhanh.sqlite` chưa trong danh sách cấm → **đã sửa cả hai** (hook `afterMain` của `copySqlite` + test; thêm
  `nhanhDir` vào danh sách cấm + test; kiểm đột biến 2/2 đỏ).
