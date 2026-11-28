/**
 * Task 222 (M5-39): the old POS ("nhanh") is gone from the website, but its name is still found in data and settings
 * written before the switch to the CRM:
 * - website orders sent there keep `source: "nhanh"` in their stored rows and in the order page's answer. The value
 *   is only ever read back: no code path writes it, nothing is sent anywhere, and those orders keep the status they
 *   had when they were last seen;
 * - an old server environment may still say COMMERCE_MODE=nhanh or COMMERCE_SOURCE=nhanh. Neither is honoured
 *   (crm/settings.ts): tests use this constant to prove it.
 * This is the only place outside the old-URL redirects allowed to name the old system (tests/no-nhanh.test.ts).
 */
export const LEGACY_SOURCE = "nhanh";
/** Every source an order row or answer can carry: the two that write today and the one that is only read back. */
export const ORDER_SOURCES = ["fixture", LEGACY_SOURCE, "crm"] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];
