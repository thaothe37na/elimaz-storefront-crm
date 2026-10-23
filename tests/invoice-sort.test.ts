import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { quoteSchema } from "../src/features/checkout/contracts";
import { createCommerce, toNhanhOrder } from "../src/server/commerce/service";

const recipient = {
	name: "Khách thử",
	mobile: "0900000000",
	address: "Địa chỉ thử nghiệm",
	cityId: 101,
	wardId: 10101,
	locationVersion: "v2" as const,
};
const lines = [{ variantId: "test-skirt-navy-xl", quantity: 1 }];
const invoice = {
	type: 2 as const,
	taxCode: "0108824877",
	name: "Công ty thử",
	address: "170 La Thành, Hà Nội",
	email: "ketoan@example.com",
};
async function api() {
	return createCommerce({
		mode: "fixture",
		deployment: "staging",
		origin: "http://127.0.0.1:4175",
		dataDir: await mkdtemp(join(tmpdir(), "elimaz-invoice-")),
	});
}
afterEach(() => vi.unstubAllEnvs());

it("accepts an invoice request only when the invoice service is enabled, and validates tax data", async () => {
	const c = await api();
	await expect(c.quote("a", { lines, recipient, invoice })).rejects.toThrow(
		/INVOICE_NOT_READY/,
	);
	vi.stubEnv("INVOICE_ENABLED", "1");
	const q = await c.quote("a", { lines, recipient, invoice });
	expect(quoteSchema.parse(q).invoice).toEqual(invoice);
	await expect(
		c.quote("a", {
			lines,
			recipient,
			invoice: { ...invoice, taxCode: undefined },
		}),
	).rejects.toThrow(/INVALID_INPUT/);
	await expect(
		c.quote("a", {
			lines,
			recipient,
			invoice: { ...invoice, taxCode: "12AB" },
		}),
	).rejects.toThrow(/INVALID_INPUT/);
	expect(
		(
			await c.quote("a", {
				lines,
				recipient,
				invoice: {
					type: 3,
					name: "Nguyễn Văn A",
					address: "Hà Nội 123",
					email: "a@example.com",
				},
			})
		).invoice?.type,
	).toBe(3);
});
it("maps the invoice to Nhanh invoice.tax/contact using the recipient as contact", () => {
	const o = toNhanhOrder(
		{
			externalRef: "ELIMAZ-x",
			recipient,
			lines: [{ sourceVariantId: 1, quantity: 1, unitPrice: 1000 }],
			invoice,
		},
		{ depotId: 7, sourceName: "Website" },
	);
	expect(o.invoice).toEqual({
		tax: {
			type: 2,
			code: "0108824877",
			name: "Công ty thử",
			address: "170 La Thành, Hà Nội",
		},
		contact: {
			name: "Khách thử",
			mobile: "0900000000",
			email: "ketoan@example.com",
		},
	});
	expect(o).not.toHaveProperty("payment");
});
it("sorts newest models first", async () => {
	const c = await api();
	const all = c.catalog({ size: 100, sort: "default" }).items.map((p) => p.id);
	const newest = c
		.catalog({ size: 100, sort: "newest" })
		.items.map((p) => p.id);
	// Newest first, then sold-out models last (stable within each group).
	const items = c.catalog({ size: 100, sort: "default" }).items;
	const sellable = new Set(
		items
			.filter((p) => p.variants.some((v) => v.available > 0))
			.map((p) => p.id),
	);
	const reversed = [...all].reverse();
	expect(newest).toEqual([
		...reversed.filter((id) => sellable.has(id)),
		...reversed.filter((id) => !sellable.has(id)),
	]);
});
