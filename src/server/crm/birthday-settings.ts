// Birthday gift settings from the CRM (Task 213d; CRM Task 512 webBirthdaySettings). COMMERCE_SOURCE=crm only.
// In crm mode the CRM gives the gifts by its own promotion.birthday_settings (Task 468), so the gift card on the order
// result page must show the CRM's numbers, not the website's saved settings.
// - Kept in this process for 60 s (the CRM caches its answer 60 s too); then asked again with If-None-Match, a 304
//   keeps the copy held.
// - The CRM failing (down, timeout, error, an answer the website cannot use) → the last copy held keeps serving; with
//   none held yet the answer is null and the card is hidden (never a number that may be wrong). After a failure the
//   CRM is not asked again for 15 s, so a CRM that is down does not slow every order page.
// - Only the six fields the card and the first-gift line need are read; any other field is ignored (the CRM shares
//   this schema with its staff screen and may add fields).
import { z } from "zod";
import type { GiftSettings } from "../birthday/rules";
import type { CrmClient } from "./client";

export const BIRTHDAY_SETTINGS_PATH = "/api/v1/web/birthdays/settings";
export const BIRTHDAY_SETTINGS_TTL_MS = 60_000;
export const BIRTHDAY_SETTINGS_RETRY_MS = 15_000;

/** The website's ranges (rules.ts giftSettingsSchema, same as the CRM's CHECKs), but not strict: extra fields drop. */
const crmGiftSettings = z.object({
	enabled: z.boolean(),
	amount: z.number().int().min(10000).max(1000000),
	daysBefore: z.number().int().min(0).max(30),
	validDays: z.number().int().min(1).max(60),
	minLeadDays: z.number().int().min(0).max(120),
	minOrder: z.number().int().min(0).max(100000000),
});

export type CrmBirthdaySettings = {
	/** The CRM's settings, or null when the CRM never answered usably since this process started. */
	get(): Promise<GiftSettings | null>;
};

export function createCrmBirthdaySettings(o: {
	client: Pick<CrmClient, "get">;
	now?: () => number;
}): CrmBirthdaySettings {
	const now = o.now ?? Date.now;
	let held: { settings: GiftSettings; etag?: string } | null = null;
	let askAfter = 0;
	let running: Promise<void> | null = null;

	async function refresh() {
		let ok = false;
		try {
			const r = await o.client.get<unknown>(
				BIRTHDAY_SETTINGS_PATH,
				undefined,
				held?.etag,
			);
			if (r.ok && r.notModified) ok = !!held;
			else if (r.ok) {
				const parsed = crmGiftSettings.safeParse(r.data);
				if (parsed.success) {
					held = { settings: parsed.data, etag: r.etag };
					ok = true;
				}
			}
		} catch {
			// A refused request (never expected for this fixed path): same as the CRM not answering.
		}
		askAfter =
			now() + (ok ? BIRTHDAY_SETTINGS_TTL_MS : BIRTHDAY_SETTINGS_RETRY_MS);
	}

	return {
		async get() {
			if (now() >= askAfter) {
				running ??= refresh().finally(() => {
					running = null;
				});
				await running;
			}
			return held ? { ...held.settings } : null;
		},
	};
}

const readers = new WeakMap<object, CrmBirthdaySettings>();
/**
 * The shop's birthday gift as the CRM gives it now (amount, minimum order), or undefined while the gift is off or the
 * CRM never answered. For the voucher box before the phone is known, when the code is a birthday gift this website
 * did not send itself (staff messaged it): one settings copy per CRM client, with the cache rules above.
 */
export async function crmBirthdayGiftNow(client: Pick<CrmClient, "get">) {
	let reader = readers.get(client);
	if (!reader) {
		reader = createCrmBirthdaySettings({ client });
		readers.set(client, reader);
	}
	const s = await reader.get();
	return s?.enabled ? { amount: s.amount, minOrder: s.minOrder } : undefined;
}
