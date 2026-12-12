# Production implementation ledger

20/10/2026. Goal: execute full website production plan, not just polish prototype.

## Baseline / rulings

- Ruling: workspace is not a Git repository (git status fails). Reuse apps/storefront without init, branch or worktree; preserve design prototype as reference.
- 16 original API tests PASS; typecheck PASS. Baseline production build started, result tracked below.
- Scope: website-first staging with fixture now; Nhanh live/merchant configuration and controlled writes/pilot are gated separately. No CRM writes or public deployment authorized by code implementation alone.
- Canonical plan: docs/superpowers/plans/2026-10-19-elimaz-website-first.md, plus specs 19/20 and current address8/focus9/density UI.
- Execution: inline, one task at a time; no automatic subagents. Keep full goal active until all requirements verified.

## Task 1 — API public contracts (in progress)

Install stack dependencies only when needed. Add runtime DTO validation at public client boundary and regression tests. Do not treat existing 16 tests as all website acceptance.

## Checkpoint 20/10 — foundation, discovery and product/cart

- Baseline build PASS before implementation. Canonical code remains apps/storefront; design prototype unchanged in this production execution.
- Installed pinned Tailwind v4/PostCSS, Motion, Radix Dialog, Lucide, fontsource fonts; Playwright/axe/Biome. Fonts are served locally.
- Ruling: eslint-config-next dependency resolution requested an unavailable @typescript-eslint/parser version. Use Biome for lint rather than forcing incompatible dependency overrides. Current lint is deliberately a small configured ruleset, not proof of all code quality.
- Task 1: public runtime schema/client, strict query filters, scripts and tests added. Error source DTOs stay server-only; live mode still unavailable. Retention/rate limits and full field-level error contract still pending.
- Task 2 (partial): responsive shell, Radix menu/search/dialog, shared inputs, footer disclosure, contact assets/animation, tokens/fonts. Menu Escape returns focus; product dialog now explicitly returns focus to initiating control. Need remaining component states/motion and full visual comparison.
- Task 3 (partial): SSR home/category/list/search/collection, Vietnamese search, server color/size/price/sort, query-bound pagination, filter/sort dialogs, content pages, staging robots and metadata. Still need campaign carousel/flash sale runtime rules and broader content readiness/URL-position tests. Facet options currently derive from first 100 models in fixture; dedicated upstream facet strategy needed before a larger live catalog.
- Task 4 (partial): gallery by color/zoom, swatch/size resolution, guest SKU/qty-only storage, drawer/full cart/qty/remove, missing media/error states. Cart edit/stock-drift/price-change UI acceptance and full state coverage remain.
- Task 5–7: auth, checkout shipping quote/recovery, order tracking and support backend/UI not implemented yet. Links to these planned routes do not claim those features exist.
- Task 8: partial QA only; no full staging acceptance, deployment, backup/restore or pilot claim.
- Task 9/10: real Nhanh connector and pilot not executed; credential and controlled-write/go-live gates remain. No CRM calls/writes this checkpoint.

### Observed verification

24 Vitest tests PASS; typecheck PASS; Biome lint PASS; production build PASS. 14 Playwright tests PASS: shell, accent search/filter/load-more, exact SKU/cart reload, product dialog focus, 6 responsive widths across 5 routes, axe critical/serious checks on home/PDP. These are narrow checks, not all SW/RX or 181 runtime states.

RED→GREEN: contract module initially missing → 3 pass; variant/cart module missing → 2 pass; new catalog filters initially ignored (3 failed) → 3 pass; product page initially absent in browser → exact SKU/reload test passes; product policy focus return failed → explicit returnFocusRef fix passes.

Test corrections: browser binaries initially absent (infra failure, not feature RED); reload test must await /gio-hang navigation before reload; alert locator scoped to form error instead of matching Next route announcer. Fixed a TSX brace error before final build.

Production build preview: http://127.0.0.1:4175 (loopback only). Restarted previous owned API server after verifying its cwd. Screenshots in docs/release/screenshots; visual review still tracked separately. Keep goal active.

Visual review: opened actual built app in Ego Lite, captured home/catalog/PDP/cart at 390/1440. Home/PDP reviewed; corrected thumbnail label wrapping and tightened hero heading on mobile. This is still an initial implementation: carousel and remaining approved states are pending, not a pixel-complete design acceptance.

## Task 5 — account in progress (20/10)

- Installed Better Auth 1.7.11, verified official docs through Context7 and installed type/source declarations. Reused better-sqlite3; customers.sqlite separate from commerce fixture. No outgoing emails or CRM calls.
- Account API has email/password, mandatory registration consent/contact, verified email gating, verification one-time ledger, reset single-use/revoke sessions, name-only basic profile, database-backed rate limit and origin/callback restrictions. Secret generated once into private local file when staging; invalid/live incomplete config fails closed.
- Native Better Auth session/password/OAuth handling; no custom password hashing, no SMS. Phone is contact only until a verified binding exists; login UI says Email. Social buttons are hidden if provider credentials are absent; implicit social linking disabled.
- Test email sink is private SQLite, not a web endpoint. Verification/reset tokens are not logged; auth route logs ignored in Next dev. Sink restricted to loopback staging. Live mail/provider configuration is still a readiness gate.
- Browser register/verify/login/profile/logout and reset/reused-link checks pass before adding stronger modal focus check. New focus-return test currently RED; fix next, not a complete account claim.

## Task 5/6 checkpoint in progress — 20/10

- Previous goal turn: progress on prototype review navigation; current execution resumes production code, not another redesign.
- Account modal focus RED→GREEN with explicit initiating control. Expanded axe found a span incorrectly used as a Radix trigger; made trigger optional and removed placeholder. Browser account+responsive+axe: 10 PASS after fix.
- Ruling: each Playwright run gets a new private test data directory. Reusing a database made legitimate database-backed auth rate limits affect subsequent runs; do not weaken rate limiting to make tests green.
- Task 6: shipping-options API added; opaque choices bound to owner, exact priced cart/address and expiry. Selected quote includes server fee/payable; pending quotes cannot submit. Fixture choices are explicitly fictional, not claims of configured merchant carriers. Nhanh remains fail-closed.
- Indexed keyed SQLite access replaces full snapshot loading/writing. Preserves one-time legacy import and existing no-overwrite test; short synchronous transactions, no network await. Intent aliases remain idempotent; fixture recovery reads stored source order, never sends create again.
- Mapper tested for both Nhanh and shop carrier profiles, package and customer fee; no autoSend/payment. Official shipping/fee and order/add docs reread 20/10; live transport/profile mapping is still gated.
- Checkout React form uses approved desktop search dropdown / mobile single-dialog city→ward flow, optional note, no online payment, compact summary/dock. Registration email is not demanded at checkout. Live invoice feature remains gated rather than presenting a fake enabled service.
- Guest browser journey, address reset, mobile focus and lost-response same-key recovery: 4 PASS. No live carrier/CRM creation.
- Orders bind an authenticated customer ID at creation only. Do not infer ownership from contact phone/email or later login. Account-owned orders also require the account session on the original browser after logout; added regression tests. Account list now reads commerce owner bindings, not the older auth test link table.
- Basic order result/details now show accepted, not-collected and not-sent independently; no fabricated delivery/tracking events. Task 7 support/private uploads/recovery lookup still pending.
- Account-order browser test and full suite in progress; do not treat the narrow passes as all 181 runtime states. Full objective remains active.

- Full browser suite at this checkpoint: 22 PASS; unit suite 40 PASS; typecheck/lint/build PASS. Expanded responsive checks now populate checkout rather than only seeing its empty-cart state. The full browser suite was run before a final mapper-only shopId integer normalization; unit/type/lint/build rerun after that mapper change.
- Visual QA found selected mobile address buttons wider than their grid columns despite zero document overflow (overflow clipping masked this). Added a reproducing bounding-box test, RED. Fix scoped min-width/max-width at the button/span. Review sticky desktop summary/submit placement as well before next claim.
- Screenshot note: Ego full-page captures can include a fixed skip-link at current scroll position despite its viewport rect remaining offscreen (top −57, bottom −9). Judge fixed controls using viewport screenshots, not stitched full-page position.

## Checkpoint 02 verified

- Final checks after address bounds/sticky-submit fixes: 40 Vitest tests PASS; 24 Playwright tests PASS; typecheck PASS; configured Biome lint PASS; production build PASS. Source hashes and precise non-claims in checkpoint-02.json.
- Address-column overflow and desktop submit placement each observed RED then GREEN. CSS uses shared tokens, not a new UI package. Captured actual built checkout and registration at 390/1440; visually reviewed both. Columns are 173px with 173px buttons at width 390; no overlap.
- Preview restarted from verified app-owned process on localhost:4175 after confirming cwd. Ego task space 23, page p1 is the production implementation space; keep for subsequent QA. No browser/CRM writes outside local fixture.
- Task 5 remains partial: full 31-state acceptance, live mail transport, configured OAuth/recovery/linking still gated. Task 6 remains partial: campaign expiry rules, complete error-state/field contracts, invoice feature readiness, and all visual/interaction states remain. Task 7 basic order read exists; request intake, private attachments and lost-guest access remain.
- Next: implement protected support intake and read-only lookup according to S09/K04. Requests do not cancel a CRM order, create a return, receive stock or refund money. Guest recovery with no verified channel must not mint access from phone/reference; use configured support contact until a verified mechanism is available.

## Task 7 — support/lookup core in progress

- Added protected service-request intake/list/read/recovery and order lookup. Source order/payment/shipment remain unchanged after a case is RECEIVED. Only the owned browser or verified customer at original purchase can access; phone/reference alone never grant access.
- Private JPEG/PNG/WebP evidence: raw input cap 5 MiB, magic+MIME+decoder validation, 20M-pixel limit, reject animation, re-encode to WebP/strip metadata, max 3 pending images. Stored outside public in support-files; GET rechecks order access and returns private/no-store/nosniff. Customer can remove only unattached images, never attached evidence. Sharp 0.35.5 was already present through Next; pinned directly after reading official docs, no separate image service.
- SQL request keys/fingerprints survive retries/restart. Attachment ownership/order scope checked in the same intake transaction. Added deterministic race test: removal waits for authorization while a case attaches the file; conditional DELETE must fail instead of unlinking evidence. Observed RED→GREEN.
- Local request quotas: 5 requests/order/day, 3 pending images/order, 20 uploads/scope/day. These are anti-abuse staging defaults, not a promise about exchange policy. Full production rate/retention/operator readiness remains Task 8.
- Exchange validator currently tests delivered evidence and a conservative 7×24-hour window. Exact policy cutoff/exceptions and complete exchange UI must be approved/implemented before enabling it for real orders; current fixture only produces AwaitingConfirmation. Do not infer free returns/refund/warranty rights.
- Support core UI RED (missing lookup/request screens) → 2 browser passes; added lost-response recovery test and full suite now 27 PASS. Unit/handler 48 PASS; typecheck/lint/build PASS. Additional populated mobile form/accessibility check in progress.
- Important remaining: operator queue/notification and audited responses, NEEDS_INFO/replies, full exchange line/quantity UI, guest recovery channel, complete tracking status projection, backup/retention, full visual acceptance. Receipt in staging is website DB intake, not proof staff/CRM received a notification; live case intake must stay gated until owner handoff is ready. No source API writes.

- Ego production task space 23 was confirmed missing by the browser runtime; inventory contains only user-owned prototype spaces 19/20/22. Did not create a replacement space or claim a user-owned space to bypass that state. Production source work and isolated Playwright test QA continue; built support visual review artifacts will be generated by the test suite, not user browser automation.

## Task 7 / built-mode QA continuation — 20/10

- Removed invalid placeholder dialog triggers from product detail; made gallery scroll region keyboard-focusable. Built axe check now passes. Hidden floating contact actions on the support-entry route because inline contact is already present and the floating control obscured mobile submit (regression RED→GREEN).
- Replaced browser-native English file-upload control with an accessible Vietnamese button and hidden native input; retains native picker and validation. Private diagnostics/test directories now ignored; traces can contain local test sessions and are not release artifacts.
- Added PLAYWRIGHT_PRODUCTION=1 mode so full browser checks run against next start and actual build. Diagnostic full run: 29 PASS. Temporary timing logs removed afterward; they did not establish a root cause for earlier intermittent timeouts.
- Final source typecheck/lint/build PASS; 48 unit tests PASS. First final-source browser run: 28 PASS, 1 timeout while filling support text before the simulated lost-response operation. Trace preserved privately; full rerun underway. Do not label checkpoint 03 verified until the result and timing stability are reviewed. No timeout increase or permission weakening.
- Preview restarted on localhost:4175 with latest successful build. No Nhanh/live carrier calls. Task 7 remains partial (operator handoff/replies/exchange/status projections); Task 8 reliability and acceptance remain open.

- Final-source full built rerun: 29 PASS in 27.3s, including the previously timed-out support recovery test. Recorded checkpoint-03 with the earlier intermittent failure explicitly retained as an open reliability issue; no claim of resolved root cause or full release readiness.

## Design fidelity correction / checkpoint 04 — 20/10

- Previous goal discussion identified a real implementation gap: 4175 basic components did not reproduce the approved current prototype. Design-release is the inventory/viewer of design-v2/prototype, not a competing UI. Restore from that source, no new redesign approval needed.
- Home now has source-derived three-banner carousel, mobile GET search, category-filtered new-products tabs, two-image styling story, curated section and shopping help. Manual arrows/dots, native snap, reduced-motion handling, inactive panels inert. No autoplay/new package.
- Fixture catalog increased from four to nine models using existing CRM-observed name/photo evidence; no live stock claim. Missing nightwear imagery remains missing. Regression fixtures adjusted explicitly for the expanded catalog, preserving same-SKU color/size validation, source filters and pagination checks.
- New home tests observed RED on missing carousel before implementation, then GREEN. Final source unit48 PASS/typecheck PASS/configured lint PASS/build PASS; full browser against actual production build31 PASS(28.4s). Browser initially found old fixed-count expectations after fixture expansion; updated to assert exact expanded results instead of weakening filters.
- Reviewed actual built home viewport at390/1440 against design-release HomeNoCampaign captures. Restored major hierarchy, not final full-packet acceptance. Complete remaining comparison is in design-fidelity-audit.md. Home campaign state/config, editorial ordering/media choice and shell parity remain open. No countdown/discount invented to fill the layout. Other packets remain partial.
- Preview restarted from app-owned PID after cwd verification with latest successful build. Checkpoint04 records source hashes; earlier intermittent browser timeouts remain an open reliability concern, not declared fixed. No CRM/network carrier writes/public deployment.

## Discovery fidelity / checkpoint 05 — 20/10

- Continued approved-design execution, not a new design. Navigation variant reuses Radix dialog with full mobile viewport, sticky close header, GET-style website search, three available category photos/four categories and support links. Missing nightwear photo remains neutral. Header receives only public preview metadata; no source credentials.
- Search now previews server catalog image/name/price, latest-query guard, 250ms debounce+AbortController cleanup, empty/read-error/retry, navigates to correct product. GET with signal added to existing commerce client; no new source mutation operation. Form submit remains available.
- Added /bo-suu-tap index and three current approved-updates.js suggestion groups (workday/soft/navy), paired source pictures, exact two-product groups, individual pricing and links between suggestions. Header/footer point to index. Sitemap includes public collection routes but staging remains noindex/disallowed.
- Visual comparison caught that base design.js two-editorial Collections had been superseded by approved-updates.js uCollections. Replaced that intermediate implementation with the actual three-group current design before checkpoint. Removed now-unused Catalog intro/control props. Important: inspect loaded override layers, not just a base render function.
- New tests RED on absent menu/search/collection structures, then GREEN. Final source typecheck/configured lint/unit48/build PASS. Full actual production-build browser35 PASS in33.5s, with responsive coverage expanded to index/detail. Viewed built menu390 and collections/detail390 plus desktop collections; recorded screenshots. Earlier intermittent timeout investigation remains open, not inferred fixed from green reruns.
- Packet02 remains PARTIAL: full advanced filtering/states, sale/campaign links, catalog/facet completeness and real-device acceptance remain. Current editorial slugs and 100-item selection are staging limitations documented in design-fidelity-audit.md. No merchant config/live integration/pilot acceptance claimed.
- Preview restarted with latest successful build from cwd-verified app-owned process. No real CRM/carrier writes or public deployment.

## Product fidelity continuation — 20/10 (checkpoint pending full built suite)

- Following packet03 + approved-updates uSizeGuide + ux-density, not a new redesign: source model code now optional public field, code/name search at server boundary, code used in PDP/info/breadcrumb when known. Existing observed CRM model codes only; no source mutation. API description updated; live model/SKU assembly still gated.
- Safe-area mobile buy dock reuses validation/add command; no implicit size, missing-size focus/scroll, unavailable size blocked. Gallery supports distinct source frames per color and exact-URL dedupe, dot/thumbnail/native/keyboard color synchronization, direct zoom/focus return, resize alignment and main-photo retry. Related cards capped to four. ProductDetails keyed by model ID to reset between models.
- Size guide contains product context, missing-value table and category-specific flat-garment measuring steps; no fabricated material, care, cm values or body-size conversion. Policy uses mobile bottom sheet / desktop drawer with full policy in separate tab. Deeper content grouped in three disclosures.
- Manual comparison caught two visual defects before closing this batch: nested disclosure inherited parent's open-minus icon (shared direct-child selector fix RED→GREEN); gallery still used inset 2:3 with icon row instead of current approved full-width mobile 4:5/counter/dots (layout check RED→GREEN). Final dock CTA fills remaining row width.
- New tests observed RED for missing product dock/size guide and code search; pure media test RED before preserving multiple source frames. Unit50/typecheck/configured lint/build PASS at frozen source. Full production-build suite underway; no complete-packet or launch-ready claim yet. Earlier intermittent timeouts remain an open Task8 reliability issue.

- Checkpoint06 frozen-source verification complete: typecheck/configured lint/unit50/build PASS; full next-start browser39 PASS in36.3s. Viewed actual built dock390 against approved Product capture and size/PDP390/1440 artifacts. Preview restarted from cwd-verified app-owned process, routes local only. No real CRM/carrier calls or public deployment. All remaining packet/content/live/device gates remain open; goal not complete.

## Cart edit/read-boundary continuation — 20/10 (verification underway)

- Implemented approved CartEdit/RemoveItem: color/size preview, incompatible-size clearing, target-SKU merge within stock/max20, removal confirmation/cancel, stable focus anchor after key-changing edits/removal. All persistence remains SKU/qty only; failed write preserves prior storage. No source stock reservation or mutation.
- Added read-only cart-products lookup (max30 bounded SKU IDs, explicit unavailable IDs, private/no-store). Cart, checkout and order product reads no longer infer removal from the first100 catalog page. Public product reads consistently project configured fixture price/stock through inventory; live transport remains fail-closed. Endpoint/HTTP input limits and unsupported write tested; public contract updated.
- Pure mutation guards compare the expected source quantity to the latest stored read, and validate the merged target before replacing. Verified stale edit after another tab changes quantity is rejected. This does not establish atomic simultaneous-tab writers; lock/isolation acceptance remains Task8. Draft decrement can remain above real stock and leaves checkout blocked until resolved, without inventing availability.
- Unknown/missing SKU shows unavailable state and blocks checkout; insufficient quantity has explicit correction, line totals and preserved color link. Price of an unknown line is not treated as free. Source read failure preserves cart and retry restores selections.
- Cart header/step sequence follows approved design. Manual390 review found floating contact obscured amounts; cart now has inline support and hides floating contact only on this route. Edit action aligned left; empty/error cart does not use an empty two-column layout.
- New mutation/SKU lookup checks observed RED before implementation, then unit55/typecheck/configured lint/build PASS. Narrow browser/cart/checkout checks pass; full next-start suite underway. New error test initially matched Next's separate route announcer as well; scoped it to the actual cart error rather than suppressing accessibility or changing product logic.
- Price-change baseline/promotion expiry, atomic multi-tab writes, full missing-media/device matrix and remaining packet acceptance are still open. No full cart/design/launch-ready claim.

- Checkpoint07 complete for this frozen batch: typecheck/configured lint/unit55/build PASS; actual next-start browser46 PASS in56.2s. Reviewed built cart390/1440 and editor390 with source Cart composition; CTA/totals unobscured. Preview restarted from cwd-verified app-owned process; local /gio-hang200. No source CRM/carrier writes/public deployment. Packet04 remains partial for price/promotion change, atomic writers and remaining device/content acceptance; goal remains active.

## Browser cart writer isolation follow-up — 20/10 (full built verification underway)

- Replaced unlocked read/modify/write with native origin-scoped Web Locks around **all current app writers**, including accepted-order cleanup. Latest storage is read only after the lock is granted. No network await inside critical callback; 5s abort removes queued work, unsupported locking fails closed. API verified against MDN Web Locks reference; no new dependency or source API operation.
- Product add and cart edit/remove/reduce now await writes, show pending state, and guard repeated actions. Cart checkout is unavailable while a local edit is committing. Stale expected-quantity guard remains inside the lock.
- Purchase cleanup and opaque receipt refs now commit together in one atomic localStorage value. Legacy v1 lines/old elimaz-applied-* markers are accepted; no prices/stock/PII added. Receipt list bounded10000 with no automatic eviction; quota/corrupt state preserves old data rather than silently clearing it. Browser data reset and old bundles remain separate migration gates; this is not a server/device ledger.
- Accepted order stays accepted when cart cleanup alone fails, with retry of cleanup rather than another create. Pure receipt test observed RED before implementation. Native held-lock tests observed RED (old add bypassed lock) then GREEN: two queued tabs retain both SKUs, unsupported API never writes, two result tabs/reload subtract once, injected quota failure then retry, timeout has no late write and a subsequent attempt succeeds.
- Typecheck/configured lint/unit56/build PASS. Narrow browser lock suite5 PASS; full production-build suite underway. No real CRM/carrier/online-payment writes or public deployment. Promotion/price baseline and full release gates remain open.

- Checkpoint08 frozen batch verification: typecheck/configured lint/unit56/build PASS; full next-start browser51 PASS in51.8s. Preview restarted from cwd-verified owned process. Current cooperating-tab writer gap addressed with native held-lock proof; legacy bundles/browser resets/devices remain gates. Price/promotion/state coverage and launch work remain; goal not complete.

## Checkpoint09 — plan v1.8, handover to Claude session — 20/10

- Codex stopped by user; last Codex edit 20:57 (price-review batch: src/features/checkout/price-review.ts, PriceReview.tsx, tests/price-review.test.ts, tests/e2e/price-review.spec.ts) was not logged above; included as-is and verified only by the suites below.
- Frozen-source verification: typecheck/configured lint/unit57/build PASS; full next-start browser55 PASS in 1.0m. No CRM/carrier calls.
- Plan v1.8 (docs/superpowers/plans): user decisions 20/10 — design prototype approved and website must match (Task 13); Nhanh adapter now per POS docs without network (Task 9a), enable/test after user turns on OpenAPI (Task 9b); never modify/delete CRM data; fee/freeship/exchange from CRM config; pilot defers flash sale, coupon, per-line exchange UI, guest access recovery; keep Google/Facebook. New Task 11 admin, 12 infrastructure.
- Next: Task 9a.

## Task 9a — Nhanh adapter per POS docs (partial) — 20/10

- Read developers.nhanh.group/pos (api-request, access-token, rate limit, webhooks, model-constant, depot, product list/detail/inventory, shipping carrier/location/fee, order add/list, order/inventory/product webhooks). No call to Nhanh; OpenAPI still off in CRM. Details and enable steps: docs/release/nhanh-readiness.md.
- Added src/server/nhanh/{config,client,mapping,webhook}.ts and routes /integrations/nhanh/{webhook,oauth}. Client allowlist: read paths + order/add only; no edit/delete/cancel. Rate-limit lock per URL until unlockedAt; lost order/add response → unknown outcome (recover with same appOrderId). OAuth callback rejects a token for another businessId; token stored server-side 0600.
- Docs findings: priceVatMode default is 2 (old mapper rejected it) → now retail+retailVat, review when VAT missing; docs recommend 3-level addresses (v1) while UI uses v2 (configurable, verify at 9b); order/list has no appOrderId filter; customerShipFee from shipping/fee is the CRM-configured customer fee; freeship threshold applied server-side.
- toNhanhOrder now sends priceVatMode 1 with the customer-visible price and optional per-line discount; existing order mapping test updated for priceVatMode. normalizeNhanhProduct delegates to the new mapper.
- Tests written with the modules (not observed RED first): tests/nhanh-adapter.test.ts 18 cases on documented payloads. Unit74/typecheck/configured lint/build PASS; next-start browser55 PASS in 56.5s.
- Remaining 9a: catalog/inventory sync into SQLite + webhook processing, wiring COMMERCE_MODE=nhanh into createCommerce, operator connection check (Task 11).

## Task 13 — design sync with approved prototype — 20/10 (Claude session)

Authority: `docs/storefront/design-v2/prototype/` (manifest design-release, 183 states) + static exports `docs/storefront/figma-sync-20261020/screens/{mobile,desktop}`. Each screen was captured side-by-side (export vs built page) at 390 and 1440 with a text diff of visible copy; evidence JPEGs in `docs/release/screenshots/design-sync/` (80 files), per-state status in `docs/storefront/website-first-screen-coverage.csv` (DESIGN_SYNCED 85 · PARTIAL 59 · DEFERRED 23 · GATED 11 · NOT_STARTED 3 · TEMPLATE 2).

User-reported defects:
- Hero: three banners Áo/Chân váy/Quần with prev/next, dots, 01/03 counter, native swipe (scroll-snap), no autoplay; copy now matches the export. New e2e checks swipe + 4.5s no-autoplay. (The carousel already existed in source; an older build on 4175 showed one slide.)
- Text running together: shared `.text-link` (inline-flex, 36px), breadcrumbs, product card name/price spacing, section heads, promises/help rows, form labels and hints moved to design spacing/line-heights.
- Search clear: native `::-webkit-search-cancel-button` hidden everywhere; one `SearchField` (icon · input · → · ×) used by home, menu, search sheet and results page; clear keeps focus.
- Motion: dialogs enter/exit (sheet slide-up on mobile, drawer slide-in ≥1000px, overlay fade), floating contact halo/breathe/ring + hover labels, product image hover zoom, address dropdown/summary chevron transitions, skeleton pulse — all disabled under `prefers-reduced-motion`.
- Address: mobile is a bottom sheet (max 90dvh) "Chọn tỉnh thành" → "Chọn phường xã" in the same sheet with search, back-to-province link, loading/error/no-match states (Address/AddressWard/Address8); desktop ≥1000px keeps the anchored searchable dropdown. New e2e for both.

Screens rewritten/synced: shared Dialog (bottom sheet/drawer/full), Header (mobile menu·logo·account·cart; desktop search + "Tra cứu đơn"), Menu, Search sheet, Footer, Home, Catalog/category/search/filter/sort/paging(6), collections, PDP (sizes S→XL, size help link, consult box, info rows, policy sheets, "Thêm giỏ thành công", "Xem ảnh"), Cart (+ empty, edit, remove), Checkout (nhanh-checkout composition, validate-on-submit, dock), order result states, order detail (AwaitingConfirmation, AccessDenied), lookup, cancel request + support case, policy/FAQ/About/Contact/Size pages, 404/error/loading, account (login/register/forgot, dashboard, orders, profile, logout).

Deliberate deviations (kept, logged in CSV): copy follows spec 14 where the export says "của bạn"/"thiết kế" in the purchase path (cart kicker, empty states, About CTA); "Đổi màu và kích cỡ" instead of technical "Đổi biến thể giỏ"; inline Zalo link on cart (floating contact covered totals); mobile inputs 16px to avoid iOS zoom; contact form and invoice/email fields omitted (no API); "Ưu đãi" nav/flash/sale states hidden (pilot); filter attributes "Thiết kế"/"Nhóm gợi ý" omitted (no catalog attributes); social buttons only when providers configured.

Handover for Task 9a (not touched here): invoice fields in quotes/checkouts; BD2026 fixture variant/price; catalog "newest" order; free-shipping threshold from CRM config; order status projection for Tracking/InTransit/Delivered/Cancelled.

Note: running `biome format --write src tests` once reformatted `src/server/commerce/service.ts` (formatter only, 22:35) — logged in the shared notes for the Task 9a session.

Verification (frozen source): unit 74 PASS, typecheck PASS, lint PASS, build PASS, `PLAYWRIGHT_PRODUCTION=1` e2e 60 PASS (55 existing, several updated to approved copy/names, + 5 new in `tests/e2e/design-sync.spec.ts`). Not done: real-device check, logged-in social flow, states marked PARTIAL/GATED/DEFERRED in the CSV.

## Task 9a — catalog sync + COMMERCE_MODE=nhanh wired (no live calls) — 20/10

- New src/server/nhanh/{store,sync,source}.ts: SQLite snapshot (nhanh.sqlite) of models/variants/categories/locations/depot; full then incremental product/list (updatedAtFrom) + product/inventory; missing parents fetched by id; webhook inbox processing (product add/update/delete, inventoryChange, order add/update for ELIMAZ- appOrderIds, appUninstalled → revoked); single-flight background refresh every 10 min. Pages read the snapshot synchronously.
- createCommerce in nhanh mode: requires settings + stored token for the configured business + a completed sync, otherwise CRM_UNAVAILABLE (never fixture). Catalog/product/cart lookup/inventory from snapshot (variant ids "nhanh-<id>", categories "nhanh-cat-<id>"); addresses from shipping/location v2 (cached); shipping options from shipping/fee with Nhanh customerShipFee and freeship threshold; carrier account data stays server-side.
- Checkout nhanh: phase 1 transaction stores intent + hidden order + fixed appOrderId "ELIMAZ-<uuid>" + order/add payload; order/add called outside the transaction; success → ACCEPTED; lost response → PROCESSING, recovery via webhook projection or order/list scan, then resend with the SAME appOrderId after 2 min (Nhanh dedupes); definite rejection → recorded, REQUOTE_REQUIRED/INTEGRATION_REVIEW, never resent under that key. Fixture path unchanged (shared submittable() check extracted).
- Public contract: checkout/order `source` now "fixture" | "nhanh"; API meta source/environment follow config, notice only for fixture. next.config allows *.nvncdn.com images.
- tests/nhanh-commerce.test.ts: 8 cases against a fake Nhanh with documented shapes (catalog/VAT/stock/hidden, no token, fee + no account leak, freeship, single order/add payload, lost response recovery without resend, definite rejection, invalid ward). Written with the code, not observed RED first.
- Unit82/typecheck/configured lint/build PASS (3 pre-existing tracing warnings). next-start browser: 59/60 PASS; 1 FAIL discovery-design.spec.ts:3 axe color-contrast in mobile menu — UI files under change by the parallel design session; reported to it.
- Still open: public order status projection beyond AwaitingConfirmation (contract literal) for tracking (Task 7), operator connection/token-expiry screen (Task 11), v1 3-level address UI if v2 has no carrier service (9b), real-response verification of retailVat/duplicate error code/saleChannel (9b).

## Gap review follow-up: pháp lý + nội dung sản phẩm — 20/10

Source: docs/storefront/21-competitor-gap-review.md (10 VN + 9 international fashion sites, Baymard/NN/g).

- Legal/trust: footer now has business identification (tên DN, mã số DN, ngày/nơi cấp, người đại diện, địa chỉ, hotline, email) read from `SITE_*` env (`src/server/site/config.ts`, `.env.example`); unset values show "đang cập nhật", never invented. Bộ Công Thương badge renders only when `SITE_MOIT_URL` (verified online.gov.vn link) is set. Social links (Facebook/Instagram/TikTok + Zalo) only when URLs are set.
- Policies: "Bảo mật và bảo vệ dữ liệu cá nhân" rewritten from what the system actually does (data collected, purposes, sharing with the order system and carriers, cookies/browser storage, data-subject rights; retention/DPO marked as pending). New `/thong-tin/kiem-hang` and `/thong-tin/khieu-nai` use the approved PolicyPending layout with only confirmed facts; terms/timelines await company approval. Footer "Thông tin" links them.
- Product content: `src/features/content/products.ts` keyed by product code for model height/weight/size worn, fabric composition, care lines and flat-garment measurements (cm). PDP shows the model note and care/material, and the size guide fills its table, only for models with real data; otherwise the existing "đang cập nhật" wording stays. No sample values added.
- PDP: "Phối cùng" from approved styling groups (collections.ts) and "Sản phẩm đã xem" (browser-only list of product slug + one variant id, max 8, no personal data).
- Cart: free-shipping progress bar ("Mua thêm … để được miễn phí giao hàng") enabled only when `SITE_FREE_SHIP_THRESHOLD`/`NHANH_FREE_SHIP_THRESHOLD` is configured, because the fixture quote does not apply the threshold yet.
- Verification: unit 86 PASS (new tests/site-config.test.ts), typecheck, lint, build PASS; production e2e 62 PASS (2 new in design-sync.spec.ts).
- Data needed from the company: business registration details + email; online.gov.vn notification link after registering the website; Facebook/Instagram/TikTok URLs; per model: model height/weight/size worn, fabric %, care, garment measurements; approved terms for inspection-on-delivery, complaint timelines, data retention and data-protection contact.
- Follow-up (request from design session): fixture quotes now apply the same published freeship threshold (SITE_FREE_SHIP_THRESHOLD, else NHANH_FREE_SHIP_THRESHOLD, or config.freeShipThreshold): merchandise ≥ threshold → customer fee 0 for every service; unset → unchanged 30k/45k. New test in shipping-checkout.test.ts. Unit87/typecheck/lint PASS.
- Follow-up: Task 9a now applies the same threshold in fixture quotes. Free-ship bar enabled: `SITE_FREE_SHIP_THRESHOLD=500000` in `.env.example`, local `.env.local` and Playwright webServer env; root layout is `force-dynamic` so footer/threshold come from runtime env. New e2e: cart progress → "đủ điều kiện" → checkout fee "Miễn phí", total 998.000. Unit 87, typecheck, lint, build PASS; production e2e 63 PASS.

## Task 14 (plan v1.9) — promotions wired into quote/checkout/order (9a side) — 21/10

- Shared engine from the design session (src/server/promotions/engine.ts) now prices options, quote and submit: flash unit price → voucher → points. Quote input accepts couponCode (≤40) and usePoints; quote returns `promotion` (couponCode, merchandiseBeforeDiscounts, coupon/couponError incl. UNAVAILABLE, points/pointsError), lines carry `listPrice` (flash) and `discount` (voucher+points per line); merchandiseTotal is after discounts; quote expiry ≤ flash program end.
- Freeship is applied on merchandise after discounts at quote time (shipping records keep fullFee); submit re-runs promotions outside the SQLite transaction and requires identical lines/total/fee, else REQUOTE_REQUIRED. All flags off → identical results to before (existing tests unchanged).
- Catalog/cart variants gain display-only `saleUnitPrice`/`saleEndsAt` when PROMO_FLASH_ENABLED (cached ≤1 min).
- Nhanh: read-only promotion/batch, couponcode, couponproduct, pricelist, pricelistproduct added to the allowlist (no coupon update/creation). Flash only from NHANH_FLASH_PRICE_LIST_IDS (prevents wholesale/agent lists). order/add: flash price in products[].price; voucher+points total as payment.discountAmount + discountType "cash" + payment.couponCode (exact to the đồng; replaces per-line discount). Points in Nhanh mode blocked (INTEGRATION_REVIEW) until usedPoints double-discount is verified.
- Tests: tests/promotions-commerce.test.ts (6) + Nhanh voucher case in nhanh-commerce.test.ts. Unit106/typecheck/lint/build PASS. next-start browser 58/63: 4 failures because .env.local (design session) enables promo flags so fixture flash price applies during e2e; 1 account checkbox selector failure from new consent box. Reported to the design session; playwright.config/specs left to it.
- Support routes for Task 14 (requested by design session): GET /commerce/v1/orders/:ref/exchange-eligibility and POST /commerce/v1/service-requests/:ref/cancel (empty body only). Nhanh mode authorizedOrder exposes the K07 status + deliveredAt from the order webhook projection so cancel/exchange windows use source facts. tests/support-routes-http.test.ts + Nhanh delivered case. Unit113/typecheck/lint PASS.

## Task 14 (plan v1.9) — UI bán hàng và tương tác (design session side) — 21/10

- Checkout "Nhập mã ưu đãi" (only when PROMO_VOUCHER_ENABLED): validates via POST /api/engagement/promotions/preview, then sends couponCode in the quote body; summary shows "Mã ưu đãi CODE −x" from quote.promotion.coupon; engine errors mapped to customer copy (hết hạn, chưa đạt tối thiểu, không áp dụng cho sản phẩm đang ưu đãi, chưa kiểm tra được…). Line prices and the price-review baseline use the flash price. Client contract (features/checkout/contracts.ts) now accepts quote `promotion` and line `listPrice`/`discount`.
- Thành viên (LOYALTY_ENABLED): /thanh-vien page (earn rule/tiers from src/features/content/loyalty.ts, empty = "đang hoàn thiện"; point value from LOYALTY_POINT_VALUE); account dashboard card "Điểm thành viên — Xác minh số điện thoại để xem điểm" (points never shown before OTP phone verification). Account also gets a "Sản phẩm yêu thích" card. Footer "Khám phá" adds Ưu đãi / Thành viên only while the flags are on.
- Đổi hàng theo từng dòng (spec 22/Q06): /don-hang/[ref]/doi-hang — per line checkbox + quantity (≤ purchased − open requests), reason (Chật, Rộng, Form/dáng, Màu, Không giống ảnh, Lỗi, Giao sai, Khác), wish (other size/colour of the same model from live variants, or another model with a note), photos required for Lỗi/Giao sai, condition confirmation, "n/m sản phẩm có thể đổi", expired/not-delivered/nothing-left states. Order page shows "Yêu cầu đổi hàng" only when the server says eligible, or the expiry message with the delivery date. Case page: exchange timeline (tiếp nhận → kiểm tra → xác nhận và gửi hàng về → ELIMAZ nhận hàng → hoàn tất/từ chối/đã hủy), "Vui lòng chưa gửi hàng cho tới khi ELIMAZ xác nhận", send-back instructions, tracking/reject reason, customer cancel while RECEIVED. Service: exchangeEligibility, cancel, per-line validation, PHOTO_REQUIRED, EXCHANGE_WINDOW_DAYS (default 7). Website creates requests only; staff create the exchange order in Nhanh.
- Badge Bộ Công Thương: SITE_MOIT_URL must be an https://online.gov.vn/ record link, otherwise hidden (test added).
- Flags stay OFF by default (.env.example documents PROMO_VOUCHER_ENABLED, PROMO_FLASH_ENABLED, LOYALTY_ENABLED, LOYALTY_POINT_VALUE, EXCHANGE_WINDOW_DAYS). Playwright webServer env pins the promo flags to 0, which fixes the 4 e2e failures 9a saw from .env.local; account.spec register step scoped to `main` (footer newsletter adds a second checkbox/"Đăng ký").
- Verification: unit 113 PASS (support.test.ts +4 exchange cases, site-config +1), typecheck, lint, build PASS; production e2e 68/68 PASS (new tests/e2e/engagement.spec.ts: wishlist guest flow, review empty state, newsletter consent, cẩm nang, flagged pages hidden). Flags-on checked on the dev server: ELIMAZTHU10 gives −39.900 on the shirt and skips the flash-sale skirt; /thanh-vien renders.
- Not covered by browser tests: exchange form end-to-end (fixture orders never reach Delivered), flags-on pages in e2e (unit + manual only). New screens are not prototype states, so the coverage CSV is unchanged.

## Checkpoint10 — plan completed to the owner-permission gates — 21/10

- Tracking (Task 7): public order DTO status is the K07 enum with shipmentStatus, carrier {name, code}, trackingUrl, deliveredAt, statusUpdatedAt from the Nhanh webhook projection (newest updatedAt wins); OrderDetails renders per-status copy, carrier code/link and verified-only timeline (e2e tracking.spec). Staff case workflow (allowed transitions, NEEDS_INFO with message, CONFIRMED with ship-back, REJECTED with reason, replies) in /quan-tri; customer "Gửi bổ sung" returns case to IN_REVIEW (support-staff.test, e2e support-reply.spec).
- 9a leftovers: gated invoice request (INVOICE_ENABLED → order/add invoice.tax/contact), catalog sort "newest" (now the default, design "Mới nhất"; "Hàng mới" → ?sort=newest, title "Thiết kế mới"). BD2026 kept unsellable (no real photo/SKU).
- Task 11: /quan-tri staff sign-in (ADMIN_ACCOUNTS scrypt, HMAC session, DB throttle, origin check), Nhanh connection status (token expiry warning, sync times, webhook pending/failed), review queue of PROCESSING/failed intents, checkout pause (CHECKOUT_PAUSED for new orders only), web publication hide/show, contact requests, support cases, audit log (admin.test, e2e admin.spec).
- Task 12 prepared: Dockerfile (non-root, healthcheck), compose.production.yml (app + Caddy HTTPS + daily backup), Caddyfile (noindex until launch), /api/health, security headers, transactional mail via Resend/Postmark wired into customer auth, scripts/backup|restore|admin-hash, docs/release/operations.md. Docker build could not run here (registry unreachable) — build on the server.
- Task 13: remaining design states resolved — network status banner, contact form (+ staff list), account/support/cart copy aligned with exports, used/expired verification link → design state (was raw JSON). Ledger: 136 DESIGN_SYNCED, 25 DEFERRED, 20 GATED, 2 TEMPLATE, 0 PARTIAL/NOT_STARTED.
- Task 8: staging-acceptance.md with SW01–33/RX01–12 mapping; lab perf (catalog LCP 2.9 s → 1.08 s after prioritising first images); backup/restore verified by test.
- Verification: unit127/typecheck/lint/build PASS; next-start e2e 75 PASS. No call to the real Nhanh CRM. 9b/10 wait for the owner's permission (docs/release/pilot.md).
- 21/10 follow-up: Docker image builds (node:22-alpine + python3/make/g++ for better-sqlite3) and runs as non-root with healthy /api/health — Dockerfile updated to this verified variant. Safari engine pass via Playwright WebKit 27.2 (`npm run test:e2e:webkit`): iPhone 14 73/73, Desktop Safari 75/75; fixes found there: dialog opener captured from event.currentTarget (Safari does not focus clicked buttons), swatch row role="group" (axe aria-prohibited-attr), floating contact hidden only for open dialogs. Chromium 75/75, unit 127. iOS Simulator unavailable (no full Xcode). 9b/10 still require the owner's permission.

## Đơn chạy thử với dữ liệu Nhanh thật (không gửi CRM) — 22/10

- `NHANH_DRY_RUN_ORDERS=1` (chỉ có hiệu lực cùng `NHANH_READ_ONLY=1`): checkout chạy đủ luồng (catalog, tồn, phí `shipping/fee` thật, báo giá, khuyến mãi) và dựng đúng body `order/add`, nhưng chỉ lưu vào `<NHANH_DATA_DIR>/nhanh-dry-run/<appOrderId>.json` (payload + bảng tóm tắt dễ đọc: ID sản phẩm Nhanh, tên, mã, màu/size, SL, giá, phí, hãng). Không gọi `order/add`. Khách vẫn mở được trang đơn. `/quan-tri` có mục "Đơn chạy thử (chưa gửi Nhanh)" (cần `ADMIN_ACCOUNTS`).
- Launch config `elimaz-storefront-nhanh-dryrun` (127.0.0.1:4175, data `.nhanh-live-data`).
- Đã chạy 1 đơn thử: EA26.154 ĐỎ/S + EA26.153 TÍM/S, Phường Láng – Hà Nội, SPX Tiêu chuẩn, 798.000đ, phí 0 (freeship ≥ 500k). Log không có `order/add`. Unit 131, typecheck, lint PASS (test mới trong nhanh-commerce.test.ts).
- Quan sát: sản phẩm Nhanh chưa có ảnh (mediaStatus MISSING).

## Quyết định người dùng 22/10 — xử lý
- Catalog Nhanh chỉ gồm mẫu có ảnh (`NHANH_REQUIRE_IMAGES`, mặc định bật): 73/277 mẫu; danh mục trống tự ẩn.
- Swatch màu đọc tên màu tiếng Việt của Nhanh (đơn, ghép, đậm/nhạt, hoa văn, sắc màu) — `src/features/catalog/swatch.ts` + tests/swatch.test.ts; nhãn màu viết hoa đầu câu.
- Footer: thông tin doanh nghiệp từ masothue.com (MST 0107813664, ngày 19/04/2017, đại diện Hoàng Thị Lan Phương, địa chỉ Giảng Võ). Nơi cấp chưa có nguồn → bỏ vế "tại …". Lưu ý: masothue ghi "Tạm ngừng KD có thời hạn".
- `/quan-tri`: ô đăng nhập nhận tên đăng nhập; tài khoản thử local `admin` (hash scrypt trong `.env.local`).
- `/danh-muc` (CatalogOverview) + link header/footer/sitemap.
- Giỏ và sheet "đã thêm vào giỏ" hiện giá flash + giá gốc gạch.
- E2E bật khuyến mãi: `npm run test:e2e:promo` (playwright.promo.config.ts, cổng 4177) 4/4.
- 9b chỉ đọc: 4/4 biến thể khớp giá/tồn; Nhanh chưa có bảng giá/voucher. Test token hết hạn. Biên bản: docs/release/acceptance-A.md. Coverage CSV và plan cập nhật.
- Unit 134, typecheck, lint, build PASS; e2e mặc định 75/75.

## 22/10 (2) — vận chuyển mặc định, sắp hết hàng, tên sản phẩm, trang chủ nháp
- Đọc CRM (chỉ `order/list`, 30 ngày, 5.498 đơn): Best Express ~2.550, SPX ~2.150, Viettel Post ~270; đơn đi bằng tài khoản riêng của shop (sendCarrierType 2). Với `NHANH_SHIP_CONNECTION=2` Nhanh không trả phí nên giữ 1.
- Checkout chỉ một lựa chọn giao hàng: `pickCarrier` theo `NHANH_PREFERRED_CARRIERS` (mặc định "Best Express,SPX,Viettel Post"), bỏ dịch vụ "Hàng nặng", ưu tiên "Tiêu chuẩn"; không có hãng ưu tiên → rẻ nhất. Kiểm thật: HN và HCM → "Best Express · Tiêu chuẩn · 30.000đ". tests/carrier-pick.test.ts.
- PDP: "Chỉ còn N sản phẩm" khi size đã chọn còn 1–3 (e2e engagement.spec).
- Tên sản phẩm Nhanh: `src/server/nhanh/naming.ts` — bỏ mã đầu tên, SM→sơ mi, CV→chân váy, viết hoa đầu câu, giữ "chữ A"; mã chuẩn hóa (EA26.115, ECV26.001) hiện dưới tên trên thẻ. tests/nhanh-naming.test.ts.
- Trang chủ nháp `/ban-nhap/trang-chu` (noindex, không link): hero 3 ảnh, dải cam kết, danh mục ảnh lớn, rail "Hàng mới tuần này", gợi ý phối đồ, chọn theo màu, ELIMAZ gợi ý, khối thương hiệu. Kiểm 1440/375, không tràn ngang.
- Unit 137, lint, build PASS; e2e mặc định 76/76, e2e khuyến mãi 4/4.
