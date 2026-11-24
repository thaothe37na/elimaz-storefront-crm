import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

/**
 * Owner 11/11/2026 (mockup "Hãng giao hàng trên web", chốt): staff choose in the admin which carriers checkout
 * offers and which one is ticked first. Kept in the data folder as one small file; no file means every carrier the
 * CRM uses is offered, as before. Carrier ids are Nhanh's (2 Viettel Post, 26 Best Express, 29 SPX).
 */
export type CarrierSettings = {
	revision: number;
	/** null = all carriers (no choice saved yet). */
	enabled: number[] | null;
	preferred: number | null;
	at?: string;
	by?: string;
};
const fileSchema = z.object({
	revision: z.number().int().nonnegative(),
	enabled: z.array(z.number().int().positive()).nullable(),
	preferred: z.number().int().positive().nullable(),
	at: z.string().optional(),
	by: z.string().optional(),
});
export const carrierSaveSchema = z.strictObject({
	revision: z.number().int().nonnegative(),
	enabled: z.array(z.number().int().positive()).min(1).max(20),
	preferred: z.number().int().positive().nullable(),
});

export class CarrierSettingsError extends Error {
	constructor(
		readonly code:
			| "REVISION_CONFLICT"
			| "NONE_ENABLED"
			| "PREFERRED_NOT_ENABLED"
			/** COMMERCE_SOURCE=crm (Task 214): carriers are set in the CRM ("Hãng trên website"), not here. */
			| "managed_in_crm",
		readonly status: number,
	) {
		super(code);
	}
}

const fileOf = (dataDir: string) => join(dataDir, "carrier-settings.json");

export function readCarrierSettings(dataDir: string): CarrierSettings {
	try {
		const parsed = fileSchema.safeParse(
			JSON.parse(readFileSync(fileOf(dataDir), "utf8")),
		);
		if (parsed.success) return parsed.data;
	} catch {
		/* no file yet: every carrier */
	}
	return { revision: 0, enabled: null, preferred: null };
}

export function saveCarrierSettings(
	dataDir: string,
	raw: unknown,
	actor: string,
	now = new Date(),
	/** Where the shop data comes from; "crm" refuses every save (409 managed_in_crm), nothing is written. */
	source?: string,
): CarrierSettings {
	if (source === "crm") throw new CarrierSettingsError("managed_in_crm", 409);
	const input = carrierSaveSchema.parse(raw);
	const current = readCarrierSettings(dataDir);
	if (input.revision !== current.revision)
		throw new CarrierSettingsError("REVISION_CONFLICT", 409);
	const enabled = [...new Set(input.enabled)];
	if (!enabled.length) throw new CarrierSettingsError("NONE_ENABLED", 400);
	if (input.preferred !== null && !enabled.includes(input.preferred))
		throw new CarrierSettingsError("PREFERRED_NOT_ENABLED", 400);
	const next: CarrierSettings = {
		revision: current.revision + 1,
		enabled,
		preferred: input.preferred,
		at: now.toISOString(),
		by: actor,
	};
	const file = fileOf(dataDir);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
	renameSync(`${file}.tmp`, file);
	return next;
}

/**
 * COMMERCE_SOURCE=crm (Task 214): the CRM decides which carriers the web shows and which one is ticked first; the
 * website only reads them (webShippingCarriers). Settings as the admin API shows them: every CRM carrier on, its
 * preferred one ticked, revision 0 (nothing to save here).
 */
export function crmCarrierSettings(
	rows: { carrierId: number; preferred?: true }[],
): CarrierSettings & { source: "crm" } {
	return {
		revision: 0,
		enabled: rows.map((r) => r.carrierId),
		preferred: rows.find((r) => r.preferred)?.carrierId ?? null,
		source: "crm",
	};
}

/**
 * The options checkout offers: only enabled carriers, the preferred one marked. If none of the enabled carriers can
 * quote this parcel (staff stopped using it in Nhanh, or it does not serve the ward), the first quotable option stays
 * so the shopper can still order; `fallback` tells the caller to warn staff.
 */
export function applyCarrierSettings<T extends { carrierId: number }>(
	options: T[],
	settings: Pick<CarrierSettings, "enabled" | "preferred">,
): { options: (T & { preferred?: true })[]; fallback: boolean } {
	const mark = (o: T) =>
		settings.preferred !== null && o.carrierId === settings.preferred
			? { ...o, preferred: true as const }
			: o;
	if (!settings.enabled) return { options: options.map(mark), fallback: false };
	const enabled = options.filter((o) =>
		settings.enabled?.includes(o.carrierId),
	);
	if (enabled.length || !options.length)
		return { options: enabled.map(mark), fallback: false };
	return { options: [options[0]], fallback: true };
}
