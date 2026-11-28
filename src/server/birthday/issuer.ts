import { randomBytes } from "node:crypto";
import type { BirthdayStore } from "./store";

/**
 * Where gift codes come from outside crm mode (crm mode: the CRM makes them, crm/birthdays.ts). Fixture (local,
 * tests): codes made here and kept in birthday.sqlite, read back by the fixture voucher source. Task 222: the old POS
 * issuer is gone.
 */
export type CampaignRequest = {
	name: string;
	count: number;
	amount: number;
	minOrder: number;
	/** Y-m-d, first and last day the code is accepted. */
	startDate: string;
	endDate: string;
};
export type Issuer = {
	kind: "fixture";
	/** Finds the campaign by name first, so a retry after an unknown outcome never creates a second one. */
	campaign(req: CampaignRequest): Promise<{ id: string; codes: string[] }>;
	markGiven(code: string): Promise<void>;
};

/** Local codes; the store keeps them in kv so the fixture voucher source can price them. */
export function fixtureIssuer(store: BirthdayStore): Issuer {
	return {
		kind: "fixture",
		async campaign(req) {
			const key = `fixture-campaign:${req.name}`;
			const had = store.kv(key);
			if (had) return JSON.parse(had) as { id: string; codes: string[] };
			const made = {
				id: `FIXTURE-${randomBytes(4).toString("hex")}`,
				codes: Array.from(
					{ length: req.count },
					() => `SN${randomBytes(4).toString("hex").toUpperCase().slice(0, 6)}`,
				),
			};
			store.setKv(key, JSON.stringify(made));
			for (const code of made.codes)
				store.setKv(`fixture-code:${code}`, JSON.stringify(req));
			return made;
		},
		async markGiven() {},
	};
}
