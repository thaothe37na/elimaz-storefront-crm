import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import sharp from "sharp";
import { expect, it } from "vitest";
import { createSupport } from "../src/server/support/service";

const ref = "TEST-order-example",
	line = { variantId: "sku-a", quantity: 2 };
async function setup() {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-support-"));
	const order = {
		status: "AwaitingConfirmation",
		createdAt: new Date().toISOString(),
		lines: [line],
	};
	const authorizeOrder = async (orderRef: string) => {
		if (orderRef !== ref) throw new Error("NOT_FOUND");
		return { scope: "guest-a", order };
	};
	return {
		dataDir,
		order,
		authorizeOrder,
		api: createSupport({ dataDir, authorizeOrder }),
	};
}
const body = {
	idempotencyKey: "support-request-123456",
	type: "CANCEL",
	reason: "CHANGED_MIND",
	message: "Nhu cầu mua đã thay đổi",
	items: [],
	attachmentRefs: [],
};
it("records a request once across retries/restart without changing the order status", async () => {
	const { api, order, dataDir, authorizeOrder } = await setup();
	const a = await api.create(ref, body),
		b = await api.create(ref, body);
	expect(a).toEqual(b);
	expect(a.state).toBe("RECEIVED");
	expect(order.status).toBe("AwaitingConfirmation");
	expect((await api.list(ref)).length).toBe(1);
	const restart = createSupport({ dataDir, authorizeOrder });
	expect(await restart.get(a.ref)).toEqual(a);
	await expect(
		api.create(ref, { ...body, message: "Nội dung khác" }),
	).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
});
it("checks permission on every request/file operation; ref or phone alone is not access", async () => {
	const { api, dataDir } = await setup();
	const a = await api.create(ref, body);
	const other = createSupport({
		dataDir,
		authorizeOrder: async () => {
			throw new Error("NOT_FOUND");
		},
	});
	await expect(other.get(a.ref)).rejects.toThrow(/NOT_FOUND/);
	await expect(other.list(ref)).rejects.toThrow(/NOT_FOUND/);
	await expect(other.create(ref, body)).rejects.toThrow(/NOT_FOUND/);
});
it("validates line quantities, reasons and exchange eligibility before receipt", async () => {
	const { api } = await setup();
	await expect(
		api.create(ref, {
			...body,
			type: "EXCHANGE",
			reason: "SIZE",
			items: [{ variantId: "sku-a", quantity: 3 }],
		}),
	).rejects.toThrow(/INVALID_INPUT|NOT_ELIGIBLE/);
	await expect(
		api.create(ref, {
			...body,
			type: "EXCHANGE",
			reason: "SIZE",
			items: [{ ...line, reason: "TOO_SMALL", wantVariantId: "sku-b" }],
			conditionConfirmed: true,
		}),
	).rejects.toThrow(/NOT_ELIGIBLE/);
	await expect(api.create(ref, { ...body, reason: "SIZE" })).rejects.toThrow(
		/INVALID_INPUT/,
	);
	await expect(
		api.create(ref, {
			...body,
			type: "QUESTION",
			items: [{ variantId: "not-in-order", quantity: 1 }],
		}),
	).rejects.toThrow(/INVALID_INPUT/);
});
it("decodes, strips metadata and stores private images; attached evidence cannot be deleted by the customer", async () => {
	const { api, dataDir } = await setup();
	const png = await sharp({
		create: { width: 12, height: 12, channels: 3, background: "#d9c7c1" },
	})
		.png()
		.toBuffer();
	const file = await api.upload(ref, "image/png", png);
	expect(file.mime).toBe("image/webp");
	const downloaded = await api.file(file.ref);
	expect((await sharp(downloaded.bytes).metadata()).format).toBe("webp");
	expect((await sharp(downloaded.bytes).metadata()).exif).toBeUndefined();
	const a = await api.create(ref, { ...body, attachmentRefs: [file.ref] });
	expect(a.attachments).toEqual([file]);
	await expect(api.removeUpload(ref, file.ref)).rejects.toThrow(
		/ATTACHMENT_LOCKED/,
	);
	const other = createSupport({
		dataDir,
		authorizeOrder: async () => {
			throw new Error("NOT_FOUND");
		},
	});
	await expect(other.file(file.ref)).rejects.toThrow(/NOT_FOUND/);
	await expect(
		readFile(join(dataDir, "..", "public", file.ref)),
	).rejects.toThrow();
});
it("rejects HTML/SVG, mismatched MIME, broken data, oversize and too many pending images", async () => {
	const { api } = await setup();
	await expect(
		api.upload(ref, "image/svg+xml", Buffer.from("<svg/>")),
	).rejects.toThrow(/INVALID_ATTACHMENT/);
	await expect(
		api.upload(ref, "image/png", Buffer.from("<html>bad</html>")),
	).rejects.toThrow(/INVALID_ATTACHMENT/);
	await expect(
		api.upload(ref, "image/png", Buffer.alloc(5 * 1024 * 1024 + 1)),
	).rejects.toThrow(/ATTACHMENT_TOO_LARGE/);
	const png = await sharp({
		create: { width: 4, height: 4, channels: 3, background: "#ffffff" },
	})
		.png()
		.toBuffer();
	await expect(api.upload(ref, "image/jpeg", png)).rejects.toThrow(
		/INVALID_ATTACHMENT/,
	);
	for (let n = 0; n < 3; n++) await api.upload(ref, "image/png", png);
	await expect(api.upload(ref, "image/png", png)).rejects.toThrow(
		/ATTACHMENT_LIMIT/,
	);
});
it("accepts exchange only with delivered evidence inside seven days and no overbought quantity", async () => {
	const { dataDir } = await setup();
	const create = (days: number) =>
		createSupport({
			dataDir,
			authorizeOrder: async () => ({
				scope: "a",
				order: {
					status: "Delivered",
					createdAt: new Date().toISOString(),
					deliveredAt: new Date(Date.now() - days * 86400000).toISOString(),
					lines: [line],
				},
			}),
		});
	const exchange = {
		...body,
		type: "EXCHANGE",
		reason: "SIZE",
		items: [
			{
				variantId: "sku-a",
				quantity: 1,
				reason: "TOO_SMALL",
				wantVariantId: "sku-b",
			},
		],
		conditionConfirmed: true,
	};
	expect((await create(2).create(ref, exchange)).state).toBe("RECEIVED");
	await expect(
		create(8).create(ref, {
			...exchange,
			idempotencyKey: "old-exchange-123456",
		}),
	).rejects.toThrow(/NOT_ELIGIBLE/);
});
it("does not delete evidence if a case attaches the upload while removal is waiting for authorization", async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-evidence-race-"));
	let gate = false,
		release: () => void = () => {};
	const api = createSupport({
		dataDir,
		authorizeOrder: async () => {
			if (gate) {
				gate = false;
				await new Promise<void>((resolve) => {
					release = resolve;
				});
			}
			return {
				scope: "a",
				order: {
					status: "AwaitingConfirmation",
					createdAt: new Date().toISOString(),
					lines: [line],
				},
			};
		},
	});
	const png = await sharp({
			create: { width: 4, height: 4, channels: 3, background: "#ffffff" },
		})
			.png()
			.toBuffer(),
		file = await api.upload(ref, "image/png", png);
	gate = true;
	const removing = api.removeUpload(ref, file.ref);
	await Promise.resolve();
	await api.create(ref, { ...body, attachmentRefs: [file.ref] });
	release();
	await expect(removing).rejects.toThrow(/ATTACHMENT_LOCKED/);
	expect((await api.file(file.ref)).bytes.length).toBeGreaterThan(0);
});

async function delivered(days = 1, exchangeDays?: number) {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-exchange-"));
	const order = {
		status: "Delivered",
		createdAt: new Date().toISOString(),
		deliveredAt: new Date(Date.now() - days * 86400000).toISOString(),
		lines: [line, { variantId: "sku-c", quantity: 1 }],
	};
	return Object.assign(
		createSupport({
			dataDir,
			exchangeDays,
			authorizeOrder: async () => ({ scope: "a", order }),
		}),
		{ dataDir },
	);
}
const exchangeBody = (n: number, items: unknown[], extra = {}) => ({
	idempotencyKey: "exchange-request-" + String(n).padStart(6, "0"),
	type: "EXCHANGE",
	reason: "SIZE",
	message: "Yêu cầu đổi sản phẩm",
	items,
	attachmentRefs: [],
	conditionConfirmed: true,
	...extra,
});
it("exchange: every line needs a reason and a wish; 'Khác' and other-model need a note; condition must be confirmed", async () => {
	const api = await delivered();
	const ok = {
		variantId: "sku-a",
		quantity: 1,
		reason: "TOO_LARGE",
		wantVariantId: "sku-b",
	};
	await expect(
		api.create(ref, exchangeBody(1, [{ variantId: "sku-a", quantity: 1 }])),
	).rejects.toThrow(/INVALID_INPUT/);
	await expect(
		api.create(ref, exchangeBody(2, [{ ...ok, wantVariantId: undefined }])),
	).rejects.toThrow(/INVALID_INPUT/);
	await expect(
		api.create(ref, exchangeBody(3, [{ ...ok, reason: "OTHER" }])),
	).rejects.toThrow(/INVALID_INPUT/);
	await expect(
		api.create(ref, exchangeBody(4, [ok], { conditionConfirmed: undefined })),
	).rejects.toThrow(/INVALID_INPUT/);
	const other = {
		variantId: "sku-a",
		quantity: 1,
		reason: "OTHER",
		note: "Muốn đổi sang mẫu váy khác",
	};
	expect((await api.create(ref, exchangeBody(5, [other]))).items[0]).toEqual(
		other,
	);
	// Exchange-only fields are refused on other request types.
	await expect(
		api.create(ref, {
			...body,
			idempotencyKey: "question-with-extra-1",
			type: "QUESTION",
			reason: "OTHER",
			conditionConfirmed: true,
		}),
	).rejects.toThrow(/INVALID_INPUT/);
});
it("exchange: defect or wrong item requires a photo", async () => {
	const api = await delivered();
	await expect(
		api.create(
			ref,
			exchangeBody(1, [
				{
					variantId: "sku-a",
					quantity: 1,
					reason: "DEFECT",
					wantVariantId: "sku-a",
				},
			]),
		),
	).rejects.toThrow(/PHOTO_REQUIRED/);
	const png = await sharp({
		create: { width: 4, height: 4, channels: 3, background: "#ffffff" },
	})
		.png()
		.toBuffer();
	const file = await api.upload(ref, "image/png", png);
	const created = await api.create(
		ref,
		exchangeBody(
			2,
			[
				{
					variantId: "sku-a",
					quantity: 1,
					reason: "WRONG_ITEM",
					note: "Nhận sai màu",
				},
			],
			{ attachmentRefs: [file.ref], reason: "WRONG_ITEM" },
		),
	);
	expect(created.attachments).toHaveLength(1);
});
it("exchange: quantity left per line counts open requests; cancel frees it and only works while RECEIVED", async () => {
	const api = await delivered();
	const item = (quantity: number) => ({
		variantId: "sku-a",
		quantity,
		reason: "TOO_SMALL",
		wantVariantId: "sku-b",
	});
	const first = await api.create(ref, exchangeBody(1, [item(1)]));
	let state = await api.exchangeEligibility(ref);
	expect(state.eligible).toBe(true);
	expect(state.lines.find((l) => l.variantId === "sku-a")).toEqual({
		variantId: "sku-a",
		purchased: 2,
		requested: 1,
		remaining: 1,
	});
	await expect(api.create(ref, exchangeBody(2, [item(2)]))).rejects.toThrow(
		/NOT_ELIGIBLE/,
	);
	const cancelled = await api.cancel(first.ref);
	expect(cancelled.state).toBe("CANCELLED");
	expect(await api.cancel(first.ref)).toEqual(cancelled);
	state = await api.exchangeEligibility(ref);
	expect(state.lines.find((l) => l.variantId === "sku-a")?.remaining).toBe(2);
	const both = await api.create(
		ref,
		exchangeBody(3, [
			item(2),
			{
				variantId: "sku-c",
				quantity: 1,
				reason: "COLOR",
				note: "Màu khác cùng mẫu",
			},
		]),
	);
	state = await api.exchangeEligibility(ref);
	expect(state).toMatchObject({ eligible: false, reason: "NOTHING_LEFT" });
	// Staff moved it on: the customer can no longer cancel.
	const db = new Database(join(api.dataDir, "commerce.sqlite"));
	db.prepare("UPDATE support_requests SET payload=? WHERE ref=?").run(
		JSON.stringify({ ...both, state: "IN_REVIEW" }),
		both.ref,
	);
	db.close();
	await expect(api.cancel(both.ref)).rejects.toThrow(/NOT_ELIGIBLE/);
});
it("exchange: window comes from configuration and eligibility explains why it is closed", async () => {
	expect(
		(await (await delivered(9, 10)).exchangeEligibility(ref)).eligible,
	).toBe(true);
	const late = await (await delivered(8)).exchangeEligibility(ref);
	expect(late).toMatchObject({
		eligible: false,
		reason: "EXPIRED",
		windowDays: 7,
	});
	expect(late.deliveredAt).toBeDefined();
	const { api } = await setup();
	expect(await api.exchangeEligibility(ref)).toMatchObject({
		eligible: false,
		reason: "NOT_DELIVERED",
	});
});
it("stops a sixth request for the same order within a day", async () => {
	const { api } = await setup();
	for (let i = 0; i < 5; i++)
		await api.create(ref, {
			...body,
			idempotencyKey: `support-limit-key-${i}-0000`,
			message: `Nhu cầu mua đã thay đổi ${i}`,
		});
	await expect(
		api.create(ref, {
			...body,
			idempotencyKey: "support-limit-key-6-0000",
			message: "Nhu cầu mua đã thay đổi 6",
		}),
	).rejects.toMatchObject({ code: "RATE_LIMITED" });
});
