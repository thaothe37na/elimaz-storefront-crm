import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createNhanhClient, NhanhError } from "../nhanh/client";
import { type NhanhSettings, readStoredToken } from "../nhanh/config";
import { createNhanhStore } from "../nhanh/store";
import type { BirthdayStore } from "./store";

/**
 * Where gift codes come from. Live: one Nhanh coupon campaign per sending day and window (promotion/batchadd), so
 * staff see the gifts in Nhanh and a code also works at the shop counter. Fixture (local, tests): codes made here and
 * kept in birthday.sqlite, read back by the fixture voucher source.
 */
export type CampaignRequest = {
	name: string;
	count: number;
	amount: number;
	minOrder: number;
	/** Nhanh Y-m-d, first and last day the code is accepted. */
	startDate: string;
	endDate: string;
};
export type Issuer = {
	kind: "nhanh" | "fixture";
	/** Finds the campaign by name first, so a retry after an unknown outcome never creates a second one. */
	campaign(req: CampaignRequest): Promise<{ id: string; codes: string[] }>;
	markGiven(code: string): Promise<void>;
	markUsed(code: string): Promise<void>;
};

const int = z.coerce.number().int();
export function nhanhIssuer(
	settings: NhanhSettings,
	fetchImpl?: typeof fetch,
): Issuer {
	const token = readStoredToken(settings.dataDir);
	const state = createNhanhStore(settings.dataDir);
	if (
		!token ||
		token.businessId !== settings.businessId ||
		token.expiredAt * 1000 <= Date.now() ||
		state.getState("tokenRevoked")
	)
		throw new NhanhError("CRM_UNAVAILABLE");
	const client = createNhanhClient({
		appId: settings.appId,
		businessId: settings.businessId,
		accessToken: token.accessToken,
		baseUrl: settings.baseUrl,
		fetch: fetchImpl,
		readOnly: settings.readOnly,
	});
	async function find(name: string) {
		const r = await client.call<unknown[]>("promotion/batch", {
			filters: { name },
			paginator: { size: 20 },
		});
		return z
			.array(z.object({ id: int.positive(), name: z.string() }).passthrough())
			.catch([])
			.parse(r.data)
			.find((b) => b.name === name)?.id;
	}
	async function codes(batchId: number) {
		const out: string[] = [];
		for await (const page of client.pages<unknown>(
			"promotion/couponcode",
			{ batchId },
			100,
			200,
		))
			for (const raw of page) {
				const c = z
					.object({ code: z.string().min(1), status: int.optional() })
					.safeParse(raw);
				if (c.success && c.data.status !== 2)
					out.push(c.data.code.toUpperCase());
			}
		return out;
	}
	return {
		kind: "nhanh",
		async campaign(req) {
			let id = await find(req.name);
			if (!id) {
				const created = await client.call<unknown>("promotion/batchadd", {
					name: req.name,
					status: 1,
					startDate: req.startDate,
					endDate: req.endDate,
					codeLength: 6,
					prefix: "SN",
					numberOfCodes: req.count,
					canUsedTimes: 1,
					valueType: 1,
					value: req.amount,
					...(req.minOrder ? { fromValue: req.minOrder } : {}),
					description: "Quà sinh nhật khách mua trên website (web tự tạo)",
				});
				id = z.object({ id: int.positive() }).parse(created.data).id;
			}
			return { id: String(id), codes: await codes(id) };
		},
		async markGiven(code) {
			await client.call("promotion/couponupdate", { act: "giveaway", code });
		},
		async markUsed(code) {
			await client.call("promotion/couponupdate", { act: "used", code });
		},
	};
}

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
		async markUsed() {},
	};
}
