# Production ↔ approved design fidelity

Updated 2026-10-20. This audit does not replace the approved design.

## Authority

`docs/storefront/design-release/review.js` embeds the current `design-v2/prototype` screen plus its loaded approved-updates/final-ui/account-ui/nhanh-checkout/ux-density layers. `design-release/manifest.json` and packet handoff documents define the inventory and acceptance. Production must reproduce that current composition, not a second simplified interpretation.

## Home implementation comparison (Task 3, still PARTIAL)

| Approved requirement | Current evidence | Remaining |
| --- | --- | --- |
| Mobile search before hero | GET search form, native browser submit | Full search suggestions/menu parity is separate |
| Three hero banners: shirt/skirt/pants | HomeShowcase native snap track, manual arrows/dots, inert inactive panels, category CTA; browser interaction 390/1440 | Editorial config and live-source missing-media modes |
| Desktop independent image/copy composition | Source-derived 48% copy / 52% image, 650px hero; screenshots visually reviewed against desktop HomeNoCampaign | Wider viewport and real-device visual acceptance |
| Mobile hero layout | Source-derived photo/copy composition, stable height; reviewed at 390 | Swipe/resize/device matrix and broken-image states |
| Four categories | Server categories and source photos; no fabricated nightwear photo | Nightwear editorial tile should match HOME WEAR treatment; category-page fidelity not accepted |
| Conditional flash sale | No fake countdown or discount shown | Campaign configuration, schedule/expiry/server pricing and sale UI not yet implemented; this is not full Home acceptance |
| New products with category tabs | Up to six cards, category selection and empty category treatment; tests verify filtering | Editorial ordering/date rules and full empty/error visual states |
| Style story with two images | Source shirt/pants photos and CTA | Match exact editorial choice (prototype uses brown shirt), not yet final art direction |
| ELIMAZ curated selection | Separate four-card section and collection CTA | Merchant-editable selection/order |
| Brand story and shopping help | Sections restored using existing brand/support source | Full packet content acceptance |

Screenshot evidence: `screenshots/home-hero-390.png`, `home-hero-1440.png` (viewport) and `home-design-390.png`, `home-design-1440.png` (full page). Viewport captures are authoritative for fixed controls; stitched full-page images can capture offscreen skip links at a different scroll offset.

Five additional staging models reuse CRM-observed design catalog names/photos (design/assets/selected-products.json, design-v4/additional-photo-sources.json, prototype product register). All IDs, inventory and API operation remain fixture data; no live source reads/writes. Missing nightwear photos remain missing. No generated model photography, bestseller claims, fictitious review counts, arbitrary discounts or countdowns.

## Remaining screen groups

- Shell/menu/search: navigation now uses full-height mobile dialog, search, photo categories, shortcuts and support links. Search has query-bound image/price previews, no-match/read-error/retry. Exact full screen/state and device acceptance remains incomplete; offer shortcut is gated with the campaign feature.
- Catalog/collection: filters/pagination exist. Collections entry now has three paired-image editorial suggestions and product-specific detail groups; header/footer open the index. Category landing layouts, advanced discovery/error states and sale screens still incomplete.
- Product: code/name/price, gallery/color sync, safe-area mobile buy dock, missing-size focus, size guide and policy sheet now have verified core interactions. Detailed content is grouped by disclosures. Approved material/measurements, source media completeness, live sale and all edge states remain incomplete.
- Cart/checkout: core validated fixture flow exists; full edit/drift/error/invoice gates and visual state inventory incomplete.
- Account/orders/support: verified core flows exist; full 31 account states, shipment projections/operator response/exchange states incomplete.
- Content/policies: sourced copy exists; complete packet-level visual acceptance still open.

Tests demonstrate the cases they cover. They do not substitute for this design comparison or accept all 181 runtime states. No packet is marked fully accepted by this audit.

## Discovery composition correction — 20/10

Authority: design-release/screens/02-discovery.md and prototype Menu/Collections source. Mobile menu photo rows/search/support were missing before this correction. Added navigation variant to existing Radix dialog; focus return/escape semantics remain shared. Missing nightwear picture remains a labeled neutral tile, no substitute photo.

Collections index uses the three current uCollections groups from approved-updates.js: Công sở mỗi ngày, Gam màu nhẹ nhàng, Nét thanh lịch thường ngày. Each has paired source SKU images and exact product groups, with individually priced products and links to the other suggestions. The base design.js two-editorial version is superseded; manual comparison caught this during the same correction and it was replaced before this checkpoint. No fabricated sales ranking, stock or discount. Current editorial configuration is code-owned, not merchant-editable. Catalog selection is still bounded to the first 100 public models while the live adapter/full catalog strategy is unfinished; do not call this live-ready merchandising.

Search preview reads the existing website catalog boundary with a 250ms debounce and AbortController cleanup. It does not filter a separate cached product mirror or expose source credentials. Error/empty/retry are distinct; latest query controls which results can render. GET support was added to the existing client wrapper without source mutation endpoints.

The new interaction checks first failed for missing screens/menu/search previews, then passed after implementation. Actual production-build full suite is recorded in the current checkpoint only once terminal results are available.

## Product correction — 20/10

Authority: packet03, base PDP composition, approved-updates.js uSizeGuide and ux-density.js disclosures. Optional public model code now appears when known. Fixture codes use the existing source catalog; name/code search stays at the server boundary. No internal test IDs are presented as customer product codes.

- Mobile dock is shown when the main add control is out of view, uses the same variant validation/add command, respects safe area, and moves floating contact controls above it. Missing size focuses the first enabled size control and scrolls into view; no implicit size substitution.
- Size guide shows source-known sizes and **missing measurement** dashes only, plus category-specific flat-garment measuring guidance. No body/garment conversion, fabricated centimeters, material or care claims. Filled-data/template/live eligibility remains pending.
- Policy presentation uses the shared Radix dialog: mobile bottom sheet, desktop drawer; detailed policy links open a separate tab, preserving purchase selection. Existing origin/order/stock permissions unchanged.
- Gallery renders distinct supplied frames per color, deduplicates only identical URLs within a color, syncs dot/native scrolling/keyboard/thumbs to color and SKU selection, and supports direct image zoom/focus return. It does not manufacture new angles from size copies. Main-image load failure has explicit retry; full broken-media matrix is still pending. Unit tests prove multiple frame handling; current real source samples remain one distinct photo per color.
- Product detail keyed by model ID to reset state between products. Related products capped to the approved four cards. Deeper purchase guidance/material consultation kept in disclosures.
- Visual QA caught an inherited accordion icon bug: a closed nested item borrowed the open parent's minus sign. Reproduced RED then restricted shared selectors to direct child summaries, with independently styled nested disclosure. This fix is shared rather than a one-off icon override.

Actual built screenshots are in the checkpoint. Full packet acceptance, real devices, promotions, published content and live source transport remain open.

Final gallery visual comparison also restored the approved full-width mobile 4:5 image, over-image counter and dot navigation (the intermediate icon row was superseded before checkpoint). Dock CTA fills remaining width as in the approved composition.

## Cart correction — 20/10

Authority: packet04 + current Cart/CartEdit/RemoveItem composition. Added variant edit (source image/color/size/price, incompatible-size clearing), target-SKU merge with stock/max-quantity guards, confirmed removal/cancel and focused return. Cart rows show unit and line totals, insufficient-stock item/action, unavailable item placeholder; invalid lines block checkout and missing prices never appear as free. Browser cart remains SKU/qty only.

The cart/checkout/order product reader now resolves requested SKU IDs through bounded read-only cart-products (max30), rather than treating absence from the first 100 catalog models as removal. Returned models use the same configured read prices/availability as inventory/quote fixtures. Unknown IDs are explicit, service errors preserve selections and retry does not seed sample items. No source catalog mutation or stock reservation.

Edits/removal compare the original line quantity to the latest storage read before applying; a verified two-tab stale edit is rejected. This is optimistic stale detection, **not** a claim of atomic multi-tab writes: truly simultaneous browser writers still need lock/isolation acceptance in Task8. No server cart/device sync or price-change baseline has been implemented by this batch; quote revalidation still determines final source price/stock. CartChanged/promotion expiry and full concurrency/missing-media matrix remain open.

Manual cart390 review found floating contact covered summary amounts. The cart now has an inline Zalo support link and hides floating contact on that route, preserving the main purchase task. Cart header/step sequence and left-aligned edit action follow the approved layout. Exact packet/device and merchandising acceptance remains partial.

## Browser cart writer follow-up — 20/10

Supersedes the earlier unverified simultaneous-writer gap for **current cooperating app tabs**: every writer (add/edit/reduce/remove/purchase cleanup) now uses the same native Web Lock, reads latest state inside the callback and writes once. No network inside the critical section. UI awaits writes, prevents repeated submission and shows failure; unsupported API/timeouts never fall back to an unlocked write. Current Chrome staging tests held the real origin lock while two tabs queued additions, and verified both SKUs remained.

Purchase cleanup now commits quantities and opaque receipt IDs in one cart-state write, supports old receipt markers, and cannot reapply a persisted receipt. Two result tabs/reload, blocked lock, aborted queue request and injected quota failure/retry are tested. Accepted server order is not relabeled unknown when only cart cleanup fails. Browser reset, legacy bundles, real devices and server/device cart remain separate acceptance gates. No source order/stock/payment change was introduced.

## Task 13 design sync — 20/10

Method: for each manifest state with a reachable route, the static export (`figma-sync-20261020/screens`) and the running app were captured side by side at 390 and 1440, plus a visible-text diff. Status per state lives in `docs/storefront/website-first-screen-coverage.csv`; images in `screenshots/design-sync/`. DESIGN_SYNCED means layout, copy and states match the export at both widths on fixture data — not live/device acceptance. Deviations and gated/deferred states are listed in progress.md (Task 13 section) and in each CSV note.
