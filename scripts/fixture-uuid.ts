// Task 218 (M5-35): CRM ids of the website's e2e fixture records, shared by scripts/export-fixture-for-crm.ts (the
// file the CRM seeds from) and the e2e specs that run against the CRM (tests/e2e/crm-outage.spec.ts). Node built-ins
// only and no import.meta, so Playwright (CommonJS transform) and jiti both load it.
import { createHash } from "node:crypto";

/** UUID namespace of the fixture export (random once, fixed forever: changing it changes every CRM id). */
export const FIXTURE_NAMESPACE = "6f1d3c2a-8b47-4e59-9a0c-2d5e7f81b3c4";
export type FixtureKind = "seller" | "category" | "product" | "variant";

/** RFC 4122 UUID v5 (SHA-1, name-based). */
export function uuidV5(namespace: string, name: string): string {
	const ns = Buffer.from(namespace.replace(/-/g, ""), "hex");
	if (ns.length !== 16) throw new Error(`namespace ${namespace} is not a UUID`);
	const hash = createHash("sha1").update(ns).update(name, "utf8").digest();
	hash[6] = (hash[6] & 0x0f) | 0x50;
	hash[8] = (hash[8] & 0x3f) | 0x80;
	const h = hash.subarray(0, 16).toString("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** CRM id of a fixture record: UUID v5 of `${kind}:${key}` under FIXTURE_NAMESPACE. */
export const fixtureUuid = (kind: FixtureKind, key: string) =>
	uuidV5(FIXTURE_NAMESPACE, `${kind}:${key}`);
/** The website's id of a seeded fixture variant in CRM mode (CRM_VARIANT_PREFIX of src/server/crm/mapping.ts, kept
 * equal by scripts/export-fixture-for-crm.test.ts). */
export const crmVariantId = (fixtureKey: string) =>
	`crm-${fixtureUuid("variant", fixtureKey)}`;
