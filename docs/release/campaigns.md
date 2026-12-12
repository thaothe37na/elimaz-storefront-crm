# Website discount campaigns

Implementation lives on branch `codex/discount-campaigns` in an isolated worktree. Not deployed and no live campaign created.

## Behavior

`PROMO_CAMPAIGNS_ENABLED=0` (default) preserves existing campaign-free behavior and does not read/create discount tables. Enable with `1` or `true` only after staging acceptance. CRM Flash Sale and website campaigns have independent switches.

Campaigns apply integer1..99% to all eligible web models, selected model IDs, or exact category IDs; include models hidden only by web publication override in the picker, preserve Nhanh's publication/image eligibility. Selected targets limited30 per campaign; all/category scopes cover current eligible members dynamically. No cumulative percentage discounts: deterministic cheapest winning offer, rounded to VND, based on current synced Nhanh price. Website campaigns do not automatically become homepage Flash Sale placements.

Drafts do not change prices. Enabled campaigns cannot be edited until paused. Time is entered/displayed in Vietnam timezone, saved UTC. Activation requires a reason and the model/variant counts of a preview that still matches the current catalog (server-enforced, `PREVIEW_REQUIRED`). Percentages above `PROMO_CAMPAIGN_MAX_PERCENT` (default 50) cannot be saved or enabled (`PERCENT_TOO_HIGH`); raise it in the environment for a real clearance. Voucher permission is winner-only; thresholds preserve existing whole-cart-after-sale-before-voucher policy.

The percentage is taken off the list price being charged (not a price precomputed from the cached catalog). With the flag off shoppers see no change; with it on, the product page sale band says ƯU ĐÃI when a website campaign wins and FLASH SALE when a Nhanh flash price wins (`variant.saleKind`).

Price and the winning campaign (id, revision, name, percent) are captured per line in quotes/orders. A quote's pricing fingerprint covers only its own lines (winning offer, its revision, price); submit re-reads campaigns inside the commerce SQLite immediate transaction and requires the same fingerprint. Quotes end at the next start/end of an offer covering one of their lines; edits or schedules on other products do not shorten or invalidate them. The voucher check skips lines that cannot currently be bought instead of failing the cart. Nhanh receives the final SKU price once; campaign reduction is not duplicated as an order-level discount, and the order note names the campaign ("Giá web đã giảm theo chương trình: … (−X%)") so CRM staff can explain the price. Existing orders remain historical snapshots.

Open owner decision: the free-shipping threshold is checked after the campaign price (same as Nhanh flash sale). A cart just above the threshold can fall below it because of a small discount and pay shipping.

## Data

Additive tables in existing persistent `commerce.sqlite`: discount_campaigns, discount_campaign_revision, discount_campaign_audit. Schema is created by write paths; read paths are readonly and return an empty revision0 snapshot when absent. Audit and campaign writes share a transaction. Back up commerce.sqlite with a SQLite-consistent backup before rollout. Do not copy fixture preview data to a production volume.

## Admin images

Existing Nhanh mapping already imports avatar/other image URLs to product galleries. Old admin DTO stripped media; new products/target APIs expose safe absolute `imageUrl`, and admin renders a thumbnail or initial fallback on missing/broken URL. This does not fetch/import a second CRM catalog or upload new pictures to Nhanh.

## Rollout

1. Review branch diff and staging verification; build/test both backend and separate admin app.
2. Take consistent backup, prepare rollback image/tag, deploy backend with campaign flag OFF. Existing site should retain prior prices.
3. Deploy admin UI separately; ensure exact gateway Origin configuration. No DB or Nhanh secrets on browser.
4. Enable flag only after explicit operator approval and verify empty campaign list/no price changes.
5. Create draft, preview affected models/SKUs and price examples, then explicitly activate desired program.
6. Roll back a mistaken program by pausing it. To disable all website campaigns use feature flag OFF and refresh quotes/caches; never rewrite historical orders.
7. Roll back code to prior release if necessary; additive tables can remain. Do not delete/restore the entire commerce DB as a code rollback, because it contains orders created since backup.

## Local isolated review

Backend fixture at4180 via `node scripts/campaign-preview.mjs --production` after build. This script sets mode fixture/stage staging and its own `.campaign-preview-data`; never imports original .env or production DB. Preview credential: preview / CampaignPreview2026!. Admin preview at4181 is a separate copy pointed at4180; running admin4176 remains connected live.

Default Playwright configuration uses4176: DO NOT run it against these previews or existing live-connected admin. Root HTTP/browser QA uses explicit4180/4181.
