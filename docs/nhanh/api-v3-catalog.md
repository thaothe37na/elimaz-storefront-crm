# Nhanh.vn POS Open API v3 — catalog

Source: https://developers.nhanh.group (same content as apidocs.nhanh.vn), crawled 2026-10-28. All 82 `/pos/*` and `/app/*` pages in the sitemap were downloaded; the sitemap and the sidebar link set match exactly (no hidden pages). The live API was not called.

Base: `POST https://pos.open.nhanh.vn/v3.0/<module>/<action>?appId=..&businessId=..`, header `Authorization: <accessToken>`, JSON body. The body is usually `{filters, paginator, dataOptions}` for reads, and a JSON object or array for writes.

## Common rules (app/*)

| Topic | Rule |
|---|---|
| Response | `code: 1` means success, with `data`, optional `paginator.next` and optional `warning`. `code: 0` means failure, with `errorCode`, `messages` (string or map) and `data`. |
| Paginator | `size` (default max 100 unless the page says otherwise), `sort` (object, per API), `next` (opaque, often `{"id": X}`; send it back exactly as received). No `next`, or a null `next`, means the end. A page with fewer than `size` rows can still have a `next`. |
| Rate limit | 150 req / 30 s per appId + businessId + URL. Over the limit you get `ERR_429` with `data.lockedSeconds` and `data.unlockedAt`; calling while locked extends the lock. It cannot be raised. Spreading calls over several apps gets all of them banned. |
| Common errors | ERR_INVALID_APP_ID, ERR_INVALID_ACCESS_TOKEN, ERR_INVALID_VERSION, ERR_INVALID_BUSINESS_ID, ERR_INVALID_DEPOT_ID (token not granted that depot), ERR_EXCEEDED_RATE_LIMIT, ERR_BUSINESS_NOT_ENABLE_API, ERR_INVALID_FORM_FIELDS, ERR_INVALID_DATA (bad JSON), ERR_403 (permission not granted to token), ERR_429. The "POS common error codes" table on the docs is **empty**. |
| Token | OAuth: `https://nhanh.vn/oauth?appId&returnLink` returns `accessCode` (valid 10 min). Exchange it for a token valid **1 year**; there is **no refresh token**. In v3 there is one token per appId + businessId, and minting a new token kills the old one after 15 min. Permissions and depots are frozen at grant time; re-grant to widen them. An "all current + future depots" option exists (since 2025-08-31). |
| Depot scoping | Inventory and other numbers only cover the depots granted to the token (a common cause of "stock mismatch"). |
| Versions | v3.0 GA 2025-08-31. **v2.0 support ends 2026-11-30.** |
| Webhooks setup | HTTPS callback URL, POST, must return HTTP 200 (no 301/302). Up to 3 retries. Slow or failing apps are deprioritised, then webhooks are disabled, then the app is locked. The verify token is sent as `Authorization` (see Uncertain). Only new events are sent, with no backfill. Advice: store the payload, return 200, process asynchronously. |

## App / auth — 2 endpoints (+1 legacy)

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/v3.0/app/getaccesstoken` | W | Exchange accessCode for accessToken | body `{accessCode, secretKey}` → `{accessToken, version, expiredAt, businessId, depotIds[], pageIds[], permissions[]}`; empty `depotIds` means all depots |
| `/v3.0/app/checkaccesstoken` | R | Inspect the token: expiry, permissions, depots, pages | body `{secretKey}`; same response shape as above |
| `/api/oauth/access_token` | W | v2 token exchange (legacy) | `version=2.0`; sunsets with v2 |

## Product — 19 endpoints

| Path | R/W | Purpose | Request params of note | Response fields that matter |
|---|---|---|---|---|
| `/product/list` | R | Paged product list | filters: `ids`(≤100), `name` (name/code/barcode), `parentId`, `gpid` (-1 standalone, -2 parent, 1 child, 2 parent+standalone, 3 child+standalone), `categoryIds` (includes child categories), `status[]`, `price{from,to}`, `brandIds` (includes child brands), `imei`, **`updatedAtFrom/To`** (unix). sort `{id: asc/desc}`; max 100/page | `id, parentId, code, barcode, name, otherName, status(int), priceVatMode, importPriceVatMode, categoryId, internalCategoryId` (**IDs only**), `prices{retail, retailVat, import, importVat, old, wholesale, avgCost}`, `images{avatar, others[]}`, `warranty{}`, `brandId`, `type`(int), `shipping{width,height,length,weight}`, `countryName`, `units{name,list[]}`, `combos[]`, `inventory{remain, shipping, damaged, holding, transfering, available, warranty{remain,holding}, depots[{id,...same}]}`, `attributes[{id (attribute VALUE id), name, nameOther, value, code, codeOther}]`, `updatedAt, createdAt, tagIds[]`. **No description/content/videos/brand name/category name.** `updatedAt` covers product info only, not stock. |
| `/product/detail` | R | One product, full detail | filters: `id` only (one product per call) | Same core fields plus `category{id,code,name}`, `internalCategory{}`, `brand{id,name}`, `type{id,name}`, `vat`, `attributes[{id,name,value,order,orderValue}]`, **`description`** (short), **`content`** (HTML body), `suppliers{}`, `videos[{title,src}]`, `branchPrices[{branch{id,name},price,wholesalePrice}]`, `childs[]` (children, structure undocumented), `tagIds[]`. Inventory here uses flat `warranty`, `warrantyHolding`, `holdingNew`, `shippingExport`. Lacks `priceVatMode`, `retailVat`. |
| `/product/add` | W | Create ≤100 products per request (array) | `appProductId`*, `name`*, `code, barcode, shippingWeight(g), vat, priceVatMode, price, oldPrice, importPrice, importPriceVatMode, importPriceVat, wholesalePrice, status, categoryId, brandId, unit, type, description, content, tagIds` (≤30 per request), `comboItems[{productId,quantity}]` | → `[{id, appProductId, barcode}]`. **No attributes, parentId, images, internalCategoryId or videos.** |
| `/product/edit` | W | Edit ONE product (object, not array) | `id`* + same fields as add except `type`, `comboItems`, `appProductId`; `tagIds` ≤30 per product; `brandId` 0/null keeps the current brand | → `{id, appProductId, barcode}` |
| `/product/externalimage` | W | Attach external image URLs (not downloaded by Nhanh) | array ≤30 products: `{id*, mode: update or deleteall, images[]≤20}` | → `[{id}]`. Used for Facebook Shop when the product has no Nhanh image. |
| `/product/category` | R | Website categories | filters `ids, name, code, status (1 active, 2 inactive)` | `id, parentId, code, name, order, image, content, status`. No updatedAt. Cache 24h. |
| `/product/internalcategory` | R | Internal (non-web) categories | filters `ids, name, code` | `id, parentId, name, code` |
| `/product/tags` | R | Product tags | filters `ids, name`; next `{id}` | `id, businessId, name, status, bgColor, textColor, createdAt` |
| `/product/brand` | R | Brands | filters `ids, name, code, status` | `id, code, name, status, parentId, createdAt` |
| `/product/inventory` | R | Lightweight stock list | filters `ids, name, depotIds, categoryId, status, brandIds, updatedAtFrom/To`; sort `{productId}`; max 100 | `productId, barcode, name, prices{retail,wholesale,import,avgCost}, inventory{remain..available, warranty{}, depots[]}`. Changelog says it filters by stock-change time; the page also has the copied note "updatedAt excludes stock" (see Uncertain). |
| `/product/combo` | R | Combo products | filters `productParentIds`(≤50), `name, categoryIds, status, price, brandIds, updatedAtFrom/To`; max 50 | `id, comboName, comboCode, avgCost, comboItems[{id,code,name,avgCost,price,qty}]` |
| `/product/gift` | R | Gifts attached to products (promotion) | filters `ids` (product ids) | `categoryId, quantity, value, promotion{id,startDate,endDate,status}, product{}, gift{}, createdAt` |
| `/product/unit` | R | Multi-unit definitions | `id, productId, createdAtFrom/To` | `id, productId, name, quantity, price, wholesalePrice` |
| `/product/batch` | R | Batches/lots | `id, productId, status, createdAtFrom/To` | `id, productId, name, manufactureDate, expiredDate, status, createdAt` |
| `/product/expire` | R | Expiry records | `billId, depotId, categoryId, internalCategoryId, expiredDateFrom/To, daysWarningFrom/To, status` | `depot{}, product{}, billId, quantity, expiredDate, priorWarningDays, status` |
| `/product/imei` | R | IMEI list | `productId, imei, depotId, status` (1 new … 11 demo) | `shopProductId, product{}, depot{}, imei, price, importPrice, status, warranty{}, extendedWarranty{}` |
| `/product/imeihistory` | R | IMEI history | `imei`* | `step{}, itemType, itemId, supplier{}, sale{}, product{}, createdAt` |
| `/product/imeisold` | R | IMEIs sold by date | `productIds, fromDate, toDate, imei, brandId`; max 50 | `id, imei, date, mode, depot{}, product{}, customer{}` |
| `/product/supplierproduct` | R | Supplier SKU mapping | `productIds, supplierIds, createdAtFrom/To` | `productId, supplierId, supplierProductCode, createdAt` |

## Order — 9 endpoints

| Path | R/W | Purpose | Request params of note | Response fields that matter |
|---|---|---|---|---|
| `/order/list` | R | Orders (all channels incl. Shopee/TikTok/Lazada) | **31-day window** per query on `createdAt`, `deliveryAt` or **`updatedAtFrom/To`**. With no created range you get the last 31 days; `ids`, customer id or phone bypass the window. Filters: `statuses[], saleChannels[], depotIds[], type, handoverId, carrier{id,code}, shippingAddress{id,mobile,cityId,districtId,wardId}`. `dataOptions{marketing:1, comboItems:1}`. Default sort id DESC | `info{id, depotId, pickupDepotId, type, mode, exportType, originalOrderId, returnFromId, idReturn, createdById/Name, saleId/Name, packedById/Name, customerCareId/Name, createdAt, updatedAt, confirmedAt, packedAt, description, privateDescription, orderIndex, status, reason, handoverIds, trackingUrl, tags[{id,name,textColor,bgColor,status}]}`; `channel{appOrderId, saleChannel, trafficSource, pageId, conversationId, fbAdsId, fbPsid, domain, shopId, shopName, affiliate{}, marketting{utmSource,utmMedium,utmCampaign}}`; `shippingAddress{id, code, name, mobile, email, address, birthday, cityId, districtId, wardId, companyName, companyAddress, taxCode}`; `products[{productId, orderProductId, typeId, code, name, appProductId, weight, quantity, price (ex-VAT), originalPrice, priceVatMode, priceAfterVAT, discount (per unit), discountAmount, avgCost, vatPercent, description, imei*, priceListName, transactionFee, paymentStatus, partialReturnStatus, usedPoints, batch{}, unit{}, partialDelivery{}, combos[], gifts[], totalAmount}]`; `carrier{id, name, service{}, carrierCode, fullCarrierCode, carrierSortCode, packageCode, checkGoods, sendCarrierType, sendCarrierAt, deliveryAt, isPartDelivery, isDeclaredFee, declaredValue, declaredFee, carrierPromotionCode, weight, shipFee, codFee, overWeightShipFee, returnFee, customerShipFee, ecomFee, carrierPaymentStatus}`; `payment{usedPoints{}, vat{}, discount{percent,amount}, couponCode, debtDueDate, deposit{}, transfer{}, credit{}, codAmount, businessPayment, businessPaymentStatus}`; `gifts[]` |
| `/order/add` | W | Create order | See "Order write rules" below | → `{id, trackingUrl, carrierCode (only when autoSend=1)}` |
| `/order/edit` | W | Edit order header, address, carrier, payment | `info{id*, description, privateDescription, status, tagIds}`, `shippingAddress{...}`, `carrier{...}`, `payment{transferAmount, transferAccountId, code}` | → `{id, trackingUrl, carrierCode}` |
| `/order/addcomplain` | W | Complaint to the carrier | `id*, reason*` (6, 7, 8, 9, 10, 33–38), `description` | → `{complainId}` |
| `/order/cancelcarrier` | W | Cancel the shipment at the carrier (not the order) | `orderId` | errors: ERR_ORDER_CARRIER_NOT_YET_SENT, ERR_ORDER_CARRIER_NO_API_CANCEL, ERR_ORDER_CARRIER_REJECT |
| `/order/deleted` | R | Deleted orders log | `ids, createdAtFrom/To` (= deletion time) | `id, createdAt (deleted at), createdById` |
| `/order/history` | R | Order action log | `orderIds*`(≤100), `type` (loguser or logcarrier), `createdAtFrom/To, steps[]` | `logId, orderId, step, status{old,new}, createdAt, createdById, createdBy` |
| `/order/source` | R | Order sources | `ids` | `id, name, status, createdAt` |
| `/order/tags` | R | Order tags | `ids, name` | `id, businessId, name, status, bgColor, textColor, createdAt` |

### Order write rules (add/edit)
- `channel.appOrderId`* is the dedupe key (appId + appOrderId). `channel.sourceName`, `affiliate{code,value,bonus}` and `marketing{utmCampaign,utmSource,utmMedium}` are optional.
- `info.status` on add may only be New (54), awaiting confirmation, Confirming (55) or Confirmed (56). `info.type` defaults to 1 (home delivery). `depotId`, `saleId`, `createdById`, `description`, `privateDescription` and `tagIds` are optional.
- Setting `depotId` makes Nhanh recompute **holding** (tạm giữ) exactly as for admin-created orders.
- `shippingAddress{name*, mobile*, email, address, cityId, districtId (required for v1), wardId, locationVersion v1 (3-level, recommended) or v2 (2-level)}`.
- `products[]` (≤500): `id*, price*, quantity*`, plus `vat`, `priceVatMode`, `discount` (on the line's total quantity), `description`, `imeis[]`, `gifts[{id,quantity,price}]`.
- `payment{depositAmount, depositAccountId, transferAmount, transferAccountId, couponCode, usedPoints, discountAmount, discountType cash or percent}`. **`couponCode` is recorded only and not used to compute the discount**: the app computes every discount itself and sends it as `discountAmount`. A Nhanh-generated coupon gets its usage counter incremented. An order-level discount is split proportionally across the lines.
- `carrier`: `sendCarrierType` 1 (Nhanh's shared account) needs `id`, `serviceId` and `info.depotId`. Type 2 (shop's own account) needs `serviceCode`, `accountId` and, where the carrier uses one, `shopId`. All of these come from `/shipping/fee`. Optional: `allowTest` 1–4, `deliveryDate`, `deliveryTime`, `customerShipFee`, `isPartDelivery`, `isDeclaredFee`, `declaredValue`, `autoSend=1` (pushes to the carrier immediately and is slower), `extraServices` (BEST `isReturnGoods`; Viettel `isDocument`, `handDelivery`), `orderPackage{weight,length,width,height,merge}`, `feeCustomerReject`, `isBrokenGoods` (added 2026-10-26).
- `invoice{tax{type 1–3, code, name, address, citizenIdNumber, passportNumber}, contact{name, mobile, email, email2}}` creates an e-invoice (needs Nhanh's invoice product).
- Edit: **send only the fields that change**; an empty value means delete. Orders already sent to the carrier, or in status Success or Returned, cannot be edited. **Order lines cannot be edited.** For marketplace orders, carrier and payment cannot be edited (address, status and tags can, since 2026-08-20).
- Every status change fires an `orderUpdate` webhook to the app.

## Shipping — 3 endpoints

| Path | R/W | Purpose | Params | Response |
|---|---|---|---|---|
| `/shipping/location` | R | Cities, districts, wards | `locationVersion*` (v1 or v2), `type*` (CITY, DISTRICT or WARD), `parentId` (for v2 WARD, parentId is the city) | `id, name, otherName`. Cache 24h. Carriers still mainly use 3-level, and Nhanh recommends v1 for now. |
| `/shipping/fee` | R | Quote fees | `type*` (1 Nhanh account, 2 shop account), `depotId, shippingWeight*, price, totalCod`, `carrier{id, service, followTotalFee, isDeclaredValue, declaredValue, promotionCode, ids[], extraServices}`, `shippingFrom*` and `shippingTo*` `{cityId, districtId, wardId, address, locationVersion}` | `[{logo, carrier{id, accountId, accountName, shopId}, service{id, name, code, description}, shipFee, codFee, declaredFee, customerShipFee}]` |
| `/shipping/carrier` | R | Carriers and services | none | `id, name, logo, status, shortName, services[{id,name,description}]` |

## Customer — 3 endpoints

| Path | R/W | Purpose | Params | Response |
|---|---|---|---|---|
| `/customer/list` | R | Customers | `ids`(≤100), `mobile, lastBoughtDateFrom/To, updatedAtFrom/To, type` (1 retail, 2 wholesale, 3 agent) | `id, type, name, mobile, code, gender (1 male, 2 female), address, email, birthday, points, saleName, startedDate, taxCode, description, locations{cityId,districtId,wardId}, location{cityId,wardId} (v2), business{}, level{id,name}, group{id,name}, totalAmount, updatedAt` |
| `/customer/add` | W | Create ≤100 customers | `name*, mobile*, type, address, gender, birthday, locations{}, email, pid, groupId, tagIds, points, taxCode, businessName, businessAddress, description, facebookLink, fromCustomer (referrer phone), saleName` | `[{id, mobile}]`. **No edit endpoint.** |
| `/customer/tags` | R | Customer tags | `ids, name` | `id, businessId, name, status, bgColor, textColor, createdAt` |

## Business — 5 endpoints

| Path | R/W | Purpose | Response |
|---|---|---|---|
| `/business/depot` | R | Depots (filters `ids`) | `id, code, name, mobile, location{cityId/Name, districtId/Name, wardId/Name, address}, locationV2{cityId/Name, wardId/Name, address}` |
| `/business/user` | R | Staff (`ids` ≤100) | `id, username, fullName, email, mobile, roleName, depots[]` (empty = all) |
| `/business/department` | R | Departments (`name, code, status`) | `id, parentId, code, name, status, createdAt` |
| `/business/supplier` | R | Suppliers (`id`) | `id, name, mobile` |
| `/business/addsupplier` | W | Create a supplier | `name*, code, mobile, email, address, taxCode, typeId, personalId, status, bank{}, note` → `{id, status}` |

## Bill (stock vouchers / POS sales) — 7 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/bill/list` | R | All import/export vouchers | **31-day window** (`fromDate/toDate` Y-m-d; ids, customerId and customerMobile bypass it). Filters `ids, type (1 in, 2 out), modes[], depotIds, orderIds, customerId, customerMobile`. `dataOptions: ["giftProducts","tags"]`. Response: `id, orderId, depotId, date, type, mode, related{}, customer{}, created{}, sale{}, supplier{}, products[{id, code, barcode, name, quantity, price, discount, vat{}, amount}], payment{...coupon{}...}, tags` |
| `/bill/retail` | R | Retail (POS) bills only | Same shape; 31-day window; permission is separate from bill/list |
| `/bill/addretail` | W | Create a retail bill | `depotId*, customer{}, products[{id*, quantity*, priceVatMode, price, discount{type,value}, vat, imeis, unitId, batchId, extendedWarranty*}], payment{cash, transfer, credit, installment, usedPoints, customerAmount, debtDueDate}, invoice{publishType...}`. No coupon, no order-level discount, gifts must be 0-price lines. → `{id, totalAmount}` |
| `/bill/deleted` | R | Deleted bills log | `ids, createdAtFrom/To` → `id, createdAt, createdById` |
| `/bill/draftlist` | R | Draft vouchers | 31-day window on `lastUpdatedAtFrom/To`; `ids, types, modes, depotIds, statuses` |
| `/bill/draftproducts` | R | Lines of draft vouchers | `billIds, types, modes, depotIds, statuses, lastUpdatedAtFrom/To` (no curl URL on the page) |
| `/bill/imexs` | R | Per-product stock movement lines | `id, fromDate, toDate, billId, type, mode, depotId, relatedDepotId, warrantyBillId, orderId(s), supplierId, product{id, categoryId, brandId, typeId, ...}` → movement lines with batch, imei, avgCost, productPrice, quantity, vat, discount, createdAt |

## Inventory — 5 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/inventory/archive` | R | Stock min/max limits ("Hạn mức tồn kho") | `productIds, depotIds, categoryId, brandId, createdAtFrom/To, updatedAtFrom/To`; max 50 → `depot{}, product{id, barcode, code, name, remain}, minRemain, maxRemain, waiting, available, createdBy, createdAt, updatedAt` |
| `/inventory/importsupplier` | W | Import voucher from a supplier | `depotId*, supplierId*, products[], description, tagIds, payment{manualDiscountType, manualDiscount, cash, transfer}, debtDueDate, updateImportPrice` → `{id, totalAmount}` |
| `/inventory/exportsupplier` | W | Return to a supplier | same shape (no `updateImportPrice`) |
| `/inventory/importother` | W | Other import | `depotId*, customer{}, products[]...` |
| `/inventory/exportother` | W | Other export | same |

## Invoice (e-invoice) — 1 endpoint

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/invoice/list` | R | E-invoices | `depotId, referenceItemId, taxType (1 draft, 2 issued, 3 adjusted, 4 replaced), taxInvoiceNumber, updatedAtFrom/To, createdAtFrom/To, issueFromDate/ToDate`; max 50 → `id, taxStatus/Name, taxType/Name, reference{ecomOrderId, itemId, itemType, itemDate}, saleChannel{}, buyer{}, products[], totalAmount, invoice{number, govNumber, date, type}` |

## Accounting — 3 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/accounting/account` | R | Cash and bank accounts (needed for `depositAccountId` / `transferAccountId`) | `id, types, status` → `id, parentId, type (1 bank, 3 store cash, 7 card), code, name, status, depotId` |
| `/accounting/debts` | R | Customer debts | `id, fromDate, toDate, code, name, mobile, itemSubType, debtType, lastRemain` |
| `/accounting/transaction` | R | Journal entries | `id, fromDate, toDate, typeDate, type, mode, filterMode, contactType` |

## Promotion — 8 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/promotion/batch` | R | Coupon campaigns | `id, couponCode, productId, depotId, name` → `id, name, description, startDate, endDate, status, numberOfCodes, valueType (1 cash, 2 %), value, valueMax, fromValue, toValue, depotIds[], notApplyWithDiscountPromotion, isCategoryApplyOnce, totalUsedTime, totalAssign` |
| `/promotion/batchadd` | W | Create a coupon campaign | `name*, status*, startDate*, endDate*, codeLength*, numberOfCodes*`(≤20000), `canUsedTimes*, valueType*, value*, depotIds, categoryIds, fromValue, toValue, prefix, suffix, valueMax, description, notApplyWithDiscountPromotion` → `{id}` |
| `/promotion/batchincreasecode` | W | Add codes to a campaign | `batchId*, couponNumber*`(≤1000), `canUsedTimes*, codeLength, prefix, suffix` |
| `/promotion/couponcode` | R | Codes in a campaign | `batchId*, code` → `depotId, code, value, valueMax, valueType, status, usedAt, totalCanUsed, totalAssigned, totalUsed, createdAt` |
| `/promotion/couponproduct` | R | Products a campaign applies to | `batchId*` → `batchId, product{id,name}`; empty means all products |
| `/promotion/couponupdate` | W | Mark a code as given away or used | `act*` (giveaway or used), `code*` → coupon row |
| `/promotion/pricelist` | R | Price lists | `ids, name, status, depotIds` → `id, name, status, startDate, endDate, createdBy, createdDateTime` |
| `/promotion/pricelistproduct` | R | Product prices per price list | `priceListIds*, productIds` → `product{id, name, code, barcode, price, remain, importPrice, category{}}, priceList[{id, name, value}]` |

## Ecom (marketplaces) — 2 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/ecom/shop` | R | Connected marketplace shops | `appIds` (8142 Lazada, 8195 Shopee, 8237 Sendo, 8238 Tiki, 8855 TikTok) → `appId, shop{id,name}, expriredAt, createdAt` |
| `/ecom/return` | R | Marketplace return/refund requests | `appId*` (Shopee, TikTok or Lazada), `shopIds, returnIdOrReturnTrackingNumber, originalEcomOrderId, createdFromAt/ToAt, updatedFromAt/ToAt, nhanhStatuses` (1–5) |

## Zalo — 2 endpoints

| Path | R/W | Purpose | Notes |
|---|---|---|---|
| `/zalo/sendzbs` | W | Send a Zalo ZBS template message | `zaloOaId*, zbsTemplateId*, mobile*, keywords*` (strip the `<>`). Only 06–22h except OTP templates. → `oaBalance, quota{}` |
| `/zalo/sendzns` | W | Deprecated ZNS | Ends after 2026-08-31 (already past) |

## Webhooks — 10 events

Envelope: `{event, businessId, data}`, POST JSON with header `Authorization: <verify token>`.

| Event | Trigger | Payload |
|---|---|---|
| `webhooksEnabled` | URL test when enabling, and later health checks | `{event}`. Must return 200 or webhooks are disabled. |
| `appUninstalled` | Business removed the app | `{event, businessId}` |
| `productAdd` | Product created | `data` = one product object (shape below). Requires the product-list permission. |
| `productUpdate` | Product info updated | Same shape as productAdd |
| `productDelete` | Products deleted | `data: [productId, ...]` |
| `inventoryChange` | Stock changed (may batch several products; combos include combo + components) | `data: [{id, typeId, code, remain, shipping, damaged, holding, transfering, available, warranty{remain,holding}, depots[{id, remain, shipping, damaged, holding, transfering, available, warranty{}}]}]`. Requires the product-list permission. |
| `orderAdd` | New order | Order object (shape below). Requires the order-list permission. |
| `orderUpdate` | Order changed, at least on every status change | Order object |
| `orderDelete` | Orders deleted | `data: [orderId, ...]` |
| `orderPartialReturn` | Partial return, or return-to-stock for a marketplace order | Order object + `originalOrder{id, channel{appOrderId, appShopId, saleChannel}}` |

**Product webhook object (as documented):** `id, parentId, code, barcode, name, otherName, status, category{id,code,name}, internalCategory{}, prices{retail, import, old, wholesale, avgCost}, vat, images{avatar,others[]}, warranty{}, brand{id,name}, type{id,name}, shipping{}, countryName, units{}, combos[], inventory{... depots[]}, attributes[{id, name, value}], updatedAt, createdAt, suppliers{}, videos[], branchPrices[], childs[], tagIds[]`.
- It does carry **attributes** (id, name and value only; no order, orderValue, code or nameOther), **tagIds**, **brand** (id and name), **prices.old**, **category** (id, code and name), internalCategory, images and childs.
- It does **NOT** carry **description**, **content**, priceVatMode or retailVat.
- The page says "same as product list", but the sample is product/detail-shaped minus description and content.

**Order webhook object** differs from `/order/list`:
- `info`: `{id, depotId, pickupDepotId, type, status, createdBy{id,name}, sale{}, technicalStaff{}, customerCare{}, createdAt, updatedAt, confirmedAt, packedAt, description, privateDescription, trackingUrl, tagIds}`
- `channel`: `{appOrderId, appShopId, appShopName, saleChannel, trafficSource{id,name}, facebook{pageId, conversationId, adId, postId}, utmCampaign, domain}`
- `shippingAddress`: `{id, name, mobile, email, address, cityId, districtId, wardId, locationVersion}`
- `products[]`: `{id, typeId, code, name, avatar, weight, quantity, price, originalPrice, discount, available, avgCost, vat{value,amount}, description, imei{}, batch{}, combos[], unit{}, gifts[]}`
- `carrier`: `{id, name, orderPackageSize{}, service{id,name,code}, carrierCode, isPartDelivery, sendCarrier{type,date}, deliveryDate, weight, shipFee, codFee, declaredFee, returnFee, customerShipFee}`
- `payment`: `{couponCode, credit{}, deposit{}, discount{type,amount}, transfer{}, usedPoints{}, vat{type,value,amount,taxCode,taxDate}}`

Not events: customers, categories, brands, tags, coupons, price lists, bills. The app/webhooks intro mentions "new sales bill" and "new warranty slip", but the event list has none for them. Vpage, Ship and WebApp events are listed as "being updated".

## Model constants

| Constant | Values |
|---|---|
| Product type | 1 normal, 2 voucher, 3 weighed, 4 IMEI, 5 package, 6 service, 7 tool, 8 batch, 9 combo, 10 multi-unit |
| **Product status** | 1 New (offline store only), **2 Selling** (shown on web + offline), **3 Stopped** (hidden everywhere), **4 Out of stock** (shown on web with "Hết hàng", not orderable; keeps URL alive) |
| parentId | -1 standalone, -2 parent, >0 child of that parent |
| priceVatMode / importPriceVatMode | 1 price incl. VAT, 2 excl. VAT (default) |
| Product VAT specials | -1 not taxable, -2 not declared, -100 0% |
| Sale channel | 1 Admin, 2 Website, 10 API, 20 Facebook, 21 Instagram, 41 Lazada, 42 Shopee, 43 Sendo, 45 Tiki, 48 TikTok Shop, 49 Zalo OA, 50 Shopee chat, 51 Lazada chat, 52 Zalo personal |
| Carrier | 2 Viettel, 5 GHN, 8 GHTK, 12 self-ship, 18 Ahamove, 22 VNPost, 24 J&T, 25 EMS, 26 Best Express, 27 NinjaVan, 28 SuperShip, 29 SPX, 30 LEX, 31 Grab |
| Order type | 1 delivery, 2 at counter, 3 pre-order, 5 gift redemption, 10 quote request, 12 exchange, 14 customer return, 15 transfer, 16 partial return, 17 loss compensation |
| **Order status** | 54 New, 55 Confirming, 56 Confirmed, 57 Awaiting customer confirm, 42 Packing, 40 Packed, 43 Awaiting pickup, 59 Shipping, 60 Success, 61 Failed, 58 Carrier cancelled, 63 Customer cancelled, 64 System cancelled, 68 Out of stock, 71 Returning, 72 Returned, 73 Change export depot, 74 Return confirmed |
| Order reason | 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 16, 18, 19, 20, 22, 23, 24, 25, 26, 29, 30, 35 (see docs; e.g. 4 duplicate, 6 out of stock, 16 no longer wants, 18 other) |
| Order step | 1–58 (1 create, 2 confirm, 7 status change, 8 sent to carrier, 13 carrier status update, 17 delete, 20 API update, 42 pack, 58 e-invoice, …) |
| Inventory type / mode | type 1 in, 2 out. mode: 1 delivery, 2 retail, 3 transfer, 4 retail gift, 5 supplier, 6 wholesale, 8 stocktake, 10 other, 13–16 warranty/repair, 17 wholesale gift, 18 order gift, 19 combo |
| Inventory related type | 1–8 (inter-business sale/import, gifts, returns, transfer, combo) |
| Accounting type / mode | type 1–12, mode 1–33 (see docs) |
| Ecom appId | 8142 Lazada, 8195 Shopee, 8237 Sendo, 8238 Tiki, 8855 TikTok |

## Fields NOT exposed by API (or exposed read-only)

- **Product variants cannot be created or edited via the API.** product/add and product/edit have no `attributes`, `parentId` or child-product params. Size/colour attributes are read-only, through list, detail and webhook.
- **No attribute master list.** There is no endpoint for attribute definitions or value catalogues. Names and values appear only inside product payloads. `attributes[].id` is the attribute VALUE id.
- **No image upload.** Only `/product/externalimage` (external URLs, ≤20 per product, update or deleteall). Videos are read-only.
- **No SEO fields** (slug, meta title or description) and no "hot / new / home" display flags anywhere in v3.
- **product/list omits** `description`, `content`, `videos`, `suppliers`, `branchPrices`, `childs`, brand name and category name. Full text needs `/product/detail` one id at a time; the webhook also lacks description and content.
- **No product delete or deleted-list API.** Deletions are seen only through the `productDelete` webhook (orders and bills have a `/deleted` list; products do not).
- **No write API** for categories, internal categories, brands, tags, price lists, gifts, units or batches.
- **No `updatedAt`** on category, brand or tag lists, so incremental sync is impossible there (docs say cache 24h).
- **No discount or "chương trình khuyến mãi / chiết khấu" programme read API.** Only coupons, price lists, product gifts and `prices.old` (the old/strike-through price).
- **Coupons are not validated or applied by order/add.** The app must compute discounts and can mark codes `used` or `giveaway` via `/promotion/couponupdate`.
- **Orders:**
  - Order lines cannot be edited after creation, and orders sent to the carrier, Success or Returned cannot be edited at all.
  - There is no order cancel endpoint other than setting a status. `cancelcarrier` only cancels the shipment.
  - Every list query is capped at a 31-day window.
- **Customers:** no edit, update, delete or deleted-list endpoint, and no customer webhook.
- **No stock reservation API.** Holding is recomputed only when an order with a `depotId` is created.
- **POS error-code table** and **order/add coupon error list** are referenced but empty in the docs.

## Uncertain / doc inconsistencies (likely copy-paste)

1. **product/inventory updatedAt.** The page and changelog (2025-11-03) say it filters by stock-change time, but the same page repeats the product/list note that "updatedAt excludes stock". Verify empirically before relying on it.
2. **Product `updatedAt` scope.** It is described as "tên, giá bán…". Whether tag, attribute, image or description edits bump `updatedAt` (and fire `productUpdate`) is undocumented.
3. **productAdd/productUpdate payload.** The text says "same as product list", but the sample is detail-shaped without description and content. The real payload may differ; capture one.
4. **Webhook verify token location.** app/webhooks says the header `Authorization`; app/create-app says "in the request body, not the header".
5. **Bill and warranty webhooks** are mentioned in the app/webhooks intro but absent from the event list.
6. **order/edit vs changelog.** The page says Returned orders cannot be edited; the changelog 2025-11-20 says edit supports setting the status to Returned.
7. **order/add allowed statuses** include "Chờ xác nhận", which has no exact constant (57 is "Chờ khách xác nhận").
8. **`/bill/draftproducts`** has no curl URL on its page, so the path is inferred.
9. **v2-era leftovers.** order/edit references `/api/shipping/feeselfconnect` and `/api/shipping/fee`; access-token mentions `/api/product/search`.
10. **Type and naming slips:**
    - product/detail `status` is "(string)" vs "(int)" in list; `videos.title` and `src` are typed "(int)".
    - product/edit response swaps the types of `id` and `appProductId`.
    - product/batch filter `id` is described as "unit id" and the response `name` as "unit name" (copied from product/unit).
    - The tags endpoints describe `status` as product, order or customer status.
    - draftlist `confirmed.approvedAt` should be `confirmedAt`.
    - ecom/shop `expriredAt` (may really be spelled so); ecom/return uses paginator `icpp` and `updateAt`.
    - order/list has `marketting`, `packedById` typed "id", and `price` typed int.
    - The model-constant VAT example arithmetic is wrong (100.000 + 10.000×10%).
    - The product/combo URL has a double slash.
    - product/add allows tagIds ≤30 "per request" while edit says ≤30 "per product".
    - zalo/zns text says ZBS.
11. **Webhooks vs `/order/list` shape differences** (`createdBy{}` vs `createdById`, `tagIds` vs `tags[]`, utm flattened, no affiliate). The mapper must handle both shapes.
12. **`childs[]`** in product detail and webhook has no documented structure.
13. **Page-size limits differ:** combo, imeisold, invoice and archive allow 50; most others 100. pricelist and pricelistproduct samples show `sort {id}`.
14. **Other services are out of scope here** (not POS): Vpage (chat, CAPI), WebApp (articles, albums, scripts), Ship, Affiliate, FinHub.
