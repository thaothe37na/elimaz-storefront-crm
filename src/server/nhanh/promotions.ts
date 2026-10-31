import { z } from "zod";
import type { Coupon, FlashProgram } from "../promotions/engine";
import {
	mapNhanhCoupon,
	mapNhanhPriceList,
	type PromotionSource,
} from "../promotions/source";
import type { createNhanhClient } from "./client";
import type { NhanhSettings } from "./config";
import { couponKey, nhanhReadCache } from "./read-cache";
import type { NhanhStore } from "./store";

// Read-only Nhanh promotion source for the shared engine (spec 22/Q03–Q05). Endpoints: promotion/batch,
// couponcode, couponproduct, pricelist, pricelistproduct. Nothing here can create, assign or update a coupon.
type Client = ReturnType<typeof createNhanhClient>;
const int = z.coerce.number().int();
const FLASH_TTL = 5 * 60000;

export function createNhanhPromotionSource(
	client: Client,
	settings: NhanhSettings,
	store: NhanhStore,
	now: () => number = () => Date.now(),
): PromotionSource {
	let flashCache: { at: number; programs: FlashProgram[] } | null = null;

	// Nhanh product ids (model or child) → website identifiers.
	function index() {
		const { models, variants } = store.readCatalog();
		const modelCode = new Map(models.map((m) => [m.id, m.code]));
		const variantModel = new Map(
			variants.map((v) => [v.variant.sourceVariantId, v.modelId]),
		);
		return { modelCode, variantModel };
	}

	async function flashPrograms(): Promise<FlashProgram[]> {
		if (flashCache && now() - flashCache.at < FLASH_TTL)
			return flashCache.programs;
		if (!settings.flashPriceListIds.length)
			return (flashCache = { at: now(), programs: [] }).programs;
		const lists = await client.call<unknown[]>("promotion/pricelist", {
			filters: { ids: settings.flashPriceListIds },
			paginator: { size: 100 },
		});
		const { variantModel } = index();
		const prices = new Map<number, Record<string, number>>();
		for await (const page of client.pages<unknown>(
			"promotion/pricelistproduct",
			{ priceListIds: settings.flashPriceListIds },
			100,
			50,
		)) {
			for (const raw of page) {
				const r = z
					.object({
						product: z.object({ id: int.positive() }),
						priceList: z
							.array(z.object({ id: int.positive(), value: z.coerce.number() }))
							.default([]),
					})
					.safeParse(raw);
				// Only child SKUs the website sells; a parent id would otherwise price every colour/size alike.
				if (!r.success || !variantModel.has(r.data.product.id)) continue;
				for (const pl of r.data.priceList) {
					if (!settings.flashPriceListIds.includes(pl.id)) continue;
					const map = prices.get(pl.id) ?? {};
					map[`nhanh-${r.data.product.id}`] = Math.round(pl.value);
					prices.set(pl.id, map);
				}
			}
		}
		const programs = z
			.array(z.unknown())
			.catch([])
			.parse(lists.data)
			.map((raw) => {
				const id = z.object({ id: int }).safeParse(raw);
				return id.success
					? mapNhanhPriceList(raw, prices.get(id.data.id) ?? {})
					: undefined;
			})
			.filter((p): p is FlashProgram => !!p);
		flashCache = { at: now(), programs };
		return programs;
	}

	// Each lookup is up to three Nhanh calls and the voucher box is public: an answer ("does not exist" included) is
	// reused for 60 seconds. Checkout asks with fresh: true so the order sees Nhanh's latest used count; the
	// website's own usage ledger is read live inside the order transaction either way (commerce/service.ts).
	async function coupon(
		code: string,
		options: { fresh?: boolean } = {},
	): Promise<Coupon | undefined> {
		const wanted = code.trim().toUpperCase();
		if (!/^[A-Z0-9_-]{1,40}$/.test(wanted)) return undefined;
		return (await nhanhReadCache().coupon.get(
			couponKey(settings, wanted),
			() => lookupCoupon(wanted),
			options,
		)) as Coupon | undefined;
	}

	async function lookupCoupon(wanted: string): Promise<Coupon | undefined> {
		const batches = await client.call<unknown[]>("promotion/batch", {
			filters: { couponCode: wanted },
			paginator: { size: 10 },
		});
		const batch = z
			.array(z.object({ id: int.positive() }).passthrough())
			.catch([])
			.parse(batches.data)[0];
		if (!batch) return undefined;
		const codes = await client.call<unknown[]>("promotion/couponcode", {
			filters: { batchId: batch.id, code: wanted },
			paginator: { size: 10 },
		});
		const row = z
			.array(z.object({ code: z.string() }).passthrough())
			.catch([])
			.parse(codes.data)
			.find((c) => c.code.toUpperCase() === wanted);
		if (!row) return undefined;
		const { modelCode, variantModel } = index();
		const productCodes = new Set<string>();
		for await (const page of client.pages<unknown>(
			"promotion/couponproduct",
			{ batchId: batch.id },
			100,
			50,
		)) {
			for (const raw of page) {
				const r = z
					.object({ product: z.object({ id: int.positive() }) })
					.safeParse(raw);
				if (!r.success) continue;
				const modelId =
					variantModel.get(r.data.product.id) ?? r.data.product.id;
				const c = modelCode.get(modelId);
				// A restricted coupon whose product is unknown here stays restricted (never widened to all products).
				productCodes.add(c || `nhanh-unknown-${r.data.product.id}`);
			}
		}
		return mapNhanhCoupon(batch, row, [...productCodes], settings.depotId);
	}

	return { flashPrograms: () => flashPrograms(), coupon };
}
