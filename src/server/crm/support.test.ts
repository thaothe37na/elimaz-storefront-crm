// Order requests through the CRM (Task 213, M5-30), against the fake CRM (a real HTTP server): photos go to the CRM
// before the request, the request carries their CRM ids, staff answers in the CRM show on the request page, the
// customer answers and withdraws there, the cancel form goes to webCancelOrder, and exchange eligibility is the CRM's.
// Orders that are not CRM orders keep the website's own requests. [WB04]
import { CANCEL_MESSAGE_MAX } from "../../features/support/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeCrm, startFakeCrm } from "../../../tests/support/fake-crm";
import { serviceRequestSchema } from "../../features/support/contracts";
import { createSupport } from "../support/service";
import { type CrmSchemas, createCrmClient } from "./client";
import { forgetOrderViews } from "./orders";
import { mapCrmRequest, requestErrorOf, toCrmRequest } from "./support";
import { LEGACY_SOURCE } from "../../features/checkout/legacy-source";

const V1 = "0b1e0000-0000-4000-8000-000000000001";
const V2 = "0b1e0000-0000-4000-8000-000000000002";
const W1 = `crm-${V1}`;
const W2 = `crm-${V2}`;
const ORDER = "ELIMAZ-crm-0001";
const day = 86_400_000;
const key = (n: number) => `support-key-${String(n).padStart(8, "0")}`;

type Order = {
	source?: string;
	status: string;
	createdAt: string;
	deliveredAt?: string;
	lines: { variantId: string; quantity: number }[];
};

function orderView(
	o: Partial<CrmSchemas["WebOrderView"]> = {},
): CrmSchemas["WebOrderView"] {
	return {
		externalRef: ORDER,
		code: "DH-0001",
		status: "delivered",
		displayStatus: "delivered",
		lines: [
			{
				variantId: V1,
				sku: "A-1",
				name: "Váy",
				qty: 2,
				unitPrice: 450_000,
				net: 900_000,
				exchangeableQty: 2,
			},
			{
				variantId: V2,
				sku: "A-2",
				name: "Áo",
				qty: 1,
				unitPrice: 300_000,
				net: 300_000,
				exchangeableQty: 1,
			},
		],
		merchandise: 1_200_000,
		discount: 0,
		shippingFee: 30_000,
		grandTotal: 1_230_000,
		createdAt: new Date(Date.now() - 5 * day).toISOString(),
		deliveredAt: new Date(Date.now() - 2 * day).toISOString(),
		exchangeUntil: new Date(Date.now() + 5 * day).toISOString(),
		cancellable: false,
		priceReview: false,
		...o,
	};
}

let photo: Buffer;
describe("order requests through the CRM", () => {
	let crm: FakeCrm;
	let dir: string;
	let order: Order;
	let scope: string;
	let logs: string[];
	beforeEach(async () => {
		photo ??= await sharp({
			create: { width: 16, height: 16, channels: 3, background: "#c0392b" },
		})
			.jpeg()
			.toBuffer();
		crm = await startFakeCrm();
		dir = mkdtempSync(join(tmpdir(), "crm-support-"));
		order = {
			source: "crm",
			status: "Delivered",
			createdAt: new Date(Date.now() - 5 * day).toISOString(),
			deliveredAt: new Date(Date.now() - 2 * day).toISOString(),
			lines: [
				{ variantId: W1, quantity: 2 },
				{ variantId: W2, quantity: 1 },
			],
		};
		scope = "guest:" + "a".repeat(64);
		crm.state.orderViews.set(ORDER, orderView());
		logs = [];
		for (const level of ["log", "warn", "error", "info"] as const)
			vi.spyOn(console, level).mockImplementation((...a: unknown[]) => {
				logs.push(a.map(String).join(" "));
			});
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		forgetOrderViews();
		await crm.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const client = () =>
		createCrmClient({
			baseUrl: crm.url,
			serviceKey: crm.serviceKey,
			timeoutMs: 400,
		});
	const support = (withCrm = true) =>
		createSupport({
			dataDir: dir,
			authorizeOrder: async (ref) => {
				if (ref !== ORDER) throw new Error("unknown order");
				return { scope, order };
			},
			...(withCrm ? { crm: { client: client() } } : {}),
		});
	const ops = (operation: string) =>
		crm.requests.filter((r) => r.operation === operation);
	const exchange = (attachmentRefs: string[] = [], k = key(1)) => ({
		idempotencyKey: k,
		type: "EXCHANGE",
		reason: "SIZE",
		message: "Váy hơi chật, đổi giúp size L",
		items: [
			{
				variantId: W1,
				quantity: 1,
				reason: "DEFECT",
				wantVariantId: W2,
				note: "Bị sứt chỉ ở vai",
			},
		],
		attachmentRefs,
		conditionConfirmed: true,
	});
	const codeOf = (p: Promise<unknown>) =>
		p.then(
			() => "OK",
			(e: { code?: string; status?: number }) => `${e.code}:${e.status}`,
		);

	describe("create [WB04]", () => {
		it("staff changed the order in the CRM: a request is checked against the CRM's lines, not the website's old copy (29/12/2026)", async () => {
			// The website still thinks one V1 was bought; the CRM says 2 V1 and no V2.
			order.lines = [
				{ variantId: W1, quantity: 1 },
				{ variantId: W2, quantity: 1 },
			];
			crm.state.orderViews.set(
				ORDER,
				orderView({ lines: [orderView().lines[0]] }),
			);
			const s = support();
			const two = exchange();
			two.items[0].quantity = 2;
			two.items[0].reason = "TOO_SMALL";
			expect(await codeOf(s.create(ORDER, two))).toBe("OK");
			const gone = exchange([], key(2));
			gone.items[0].variantId = W2;
			gone.items[0].reason = "TOO_SMALL";
			expect(await codeOf(s.create(ORDER, gone))).toBe("INVALID_INPUT:400");
		});

		it("an exchange with 2 photos: 2 uploads (WebP, own keys) then 1 request with their CRM ids", async () => {
			const s = support();
			const a = await s.upload(ORDER, "image/jpeg", photo);
			const b = await s.upload(ORDER, "image/jpeg", photo);
			const created = await s.create(ORDER, exchange([a.ref, b.ref]));
			const order = crm.requests
				.filter((r) => r.operation !== "webGetOrder")
				.map((r) => r.operation);
			expect(order).toEqual([
				"webUploadRequestFile",
				"webUploadRequestFile",
				"webCreateRequest",
			]);
			const uploads = ops("webUploadRequestFile");
			expect(uploads.map((u) => u.headers["content-type"])).toEqual([
				"image/webp",
				"image/webp",
			]);
			// The website's WebP (sharp), not the original JPEG.
			expect((uploads[0].body as Buffer).subarray(8, 12).toString()).toBe(
				"WEBP",
			);
			expect(uploads[0].headers["idempotency-key"]).toBe(a.ref);
			const fileIds = [...crm.state.files.keys()];
			const body = ops("webCreateRequest")[0]
				.body as CrmSchemas["WebCreateRequestBody"];
			expect(body).toEqual({
				kind: "exchange",
				reason: "SIZE",
				message: "Váy hơi chật, đổi giúp size L",
				lines: [
					{
						variantId: V1,
						qty: 1,
						reason: "DEFECT",
						wantVariantId: V2,
						note: "Bị sứt chỉ ở vai",
					},
				],
				fileIds,
				conditionConfirmed: true,
			});
			expect(serviceRequestSchema.safeParse(created).success).toBe(true);
			expect(created).toMatchObject({
				ref: "YC-0001",
				orderRef: ORDER,
				type: "EXCHANGE",
				state: "RECEIVED",
			});
			expect(created.attachments.map((x) => x.ref)).toEqual([a.ref, b.ref]);
			// The photos are now the request's: listed with it, no longer "waiting".
			expect(await s.uploads(ORDER)).toEqual([]);
			const listed = await s.list(ORDER);
			expect(listed.map((r) => r.ref)).toEqual(["YC-0001"]);
			expect(listed[0].attachments).toHaveLength(2);
		});

		it("same key → the CRM gets one request; same key, other text → conflict", async () => {
			const s = support();
			const first = await s.create(ORDER, {
				...exchange([], key(2)),
				items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
			});
			const again = await s.create(ORDER, {
				...exchange([], key(2)),
				items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
			});
			expect(again.ref).toBe(first.ref);
			expect(ops("webCreateRequest")).toHaveLength(1);
			expect(
				await codeOf(
					s.create(ORDER, {
						...exchange([], key(2)),
						message: "Một nội dung khác hẳn",
						items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
					}),
				),
			).toBe("IDEMPOTENCY_CONFLICT:409");
		});

		it("CRM down → 503 and nothing kept; back up, same key → one request", async () => {
			const s = support();
			const body = {
				...exchange([], key(3)),
				items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
			};
			crm.down();
			expect(await codeOf(s.create(ORDER, body))).toBe("CRM_UNAVAILABLE:503");
			crm.up();
			const created = await s.create(ORDER, body);
			expect(created.ref).toBe("YC-0001");
			// Lost answer: the CRM wrote, the website resends the same key → the stored answer, still one request.
			const lost = {
				...body,
				idempotencyKey: key(4),
				type: "QUESTION",
				reason: "OTHER",
				items: [],
				conditionConfirmed: undefined,
			};
			crm.script("webCreateRequest", { kind: "lose-answer" });
			expect(await codeOf(s.create(ORDER, lost))).toBe("CRM_UNAVAILABLE:503");
			const resent = await s.create(ORDER, lost);
			expect(resent.ref).toBe("YC-0002");
			expect(crm.state.requests.get(ORDER)).toHaveLength(2);
		});

		it("the CRM's refusals become the words the form already has", async () => {
			const s = support();
			const body = (n: number) => ({
				...exchange([], key(10 + n)),
				items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
			});
			for (const [n, [error, status, want]] of (
				[
					["window_closed", 422, "NOT_ELIGIBLE:409"],
					["qty_exceeded", 422, "NOT_ELIGIBLE:409"],
					["photo_required", 422, "PHOTO_REQUIRED:400"],
					["file_rejected", 422, "INVALID_ATTACHMENT:400"],
					["too_fast", 429, "RATE_LIMITED:429"],
					["something_new", 422, "INVALID_INPUT:400"],
				] as const
			).entries()) {
				crm.script("webCreateRequest", { kind: "error", status, error });
				expect(await codeOf(s.create(ORDER, body(n)))).toBe(want);
			}
			// Real rules of the fake CRM: more than exchangeable → qty_exceeded.
			crm.state.orderViews.set(
				ORDER,
				orderView({
					lines: orderView().lines.map((l) => ({ ...l, exchangeableQty: 0 })),
				}),
			);
			expect(await codeOf(s.create(ORDER, body(9)))).toBe("NOT_ELIGIBLE:409");
			// Only the CRM's code is logged, never the customer's text.
			expect(logs.join("\n")).not.toContain("sứt chỉ");
			expect(logs.join("\n")).toContain("qty_exceeded");
		});

		it("website checks still come first: a defect without a photo never reaches the CRM", async () => {
			expect(await codeOf(support().create(ORDER, exchange()))).toBe(
				"PHOTO_REQUIRED:400",
			);
			expect(ops("webCreateRequest")).toHaveLength(0);
		});
	});

	describe("the request page: staff words from the CRM [WB04]", () => {
		it("a staff message (visible) and needs_info show; the customer answers; then withdraws a new one", async () => {
			const s = support();
			const created = await s.create(ORDER, {
				...exchange([], key(20)),
				items: [{ ...exchange().items[0], reason: "TOO_SMALL" }],
			});
			const at = crm.state.requests.get(ORDER)?.[0];
			if (!at) throw new Error("no request");
			at.status = "needs_info";
			at.messages.push({
				id: "7e570000-0000-4000-8000-000000000001",
				from: "staff",
				body: "Chị gửi giúp ảnh nhãn mác nhé",
				createdAt: "2026-11-25T10:00:00+07:00",
			});
			const page = await s.get(created.ref);
			expect(page.state).toBe("NEEDS_INFO");
			expect(page.replies).toEqual([
				{
					ref: "7e570000-0000-4000-8000-000000000001",
					message: "Chị gửi giúp ảnh nhãn mác nhé",
					createdAt: "2026-11-25T03:00:00.000Z",
					from: "staff",
				},
			]);
			const answered = await s.reply(created.ref, {
				message: "Em đã gửi ảnh qua Zalo ạ",
			});
			expect(answered.state).toBe("IN_REVIEW");
			expect(answered.replies.map((r) => r.from)).toEqual([
				"staff",
				"customer",
			]);
			const reply = ops("webReplyRequest")[0];
			expect(reply.path).toBe(
				`/api/v1/web/orders/${ORDER}/requests/${created.ref}/messages`,
			);
			// A double tap sends the same key: one message at the CRM.
			await expect(
				s.reply(created.ref, { message: "Em đã gửi ảnh qua Zalo ạ" }),
			).resolves.toMatchObject({ state: "IN_REVIEW" });
			expect(at.messages.filter((m) => m.from === "customer")).toHaveLength(1);

			const question = await s.create(ORDER, {
				idempotencyKey: key(21),
				type: "QUESTION",
				reason: "OTHER",
				message: "Shop cho hỏi khi nào có size M",
			});
			const withdrawn = await s.cancel(question.ref);
			expect(withdrawn.state).toBe("CANCELLED");
			// Staff started on it → the CRM says no → the form's "not eligible".
			at.status = "in_review";
			expect(await codeOf(s.cancel(created.ref))).toBe("NOT_ELIGIBLE:409");
		});

		it("a request staff made in the CRM is listed and opens; return requests are left out", async () => {
			const s = support();
			const now = new Date().toISOString();
			crm.state.requests.set(ORDER, [
				{
					ref: "YC-0042",
					kind: "question",
					reason: "OTHER",
					message: "Nhân viên ghi thay khách",
					status: "in_review",
					lines: [],
					fileCount: 0,
					messages: [],
					createdAt: now,
					updatedAt: now,
					fileIds: [],
				},
				{
					ref: "YC-0043",
					kind: "return",
					reason: "QUALITY",
					message: "Trả hàng",
					status: "received",
					lines: [],
					fileCount: 0,
					messages: [],
					createdAt: now,
					updatedAt: now,
					fileIds: [],
				},
			]);
			const list = await s.list(ORDER);
			expect(list.map((r) => r.ref)).toEqual(["YC-0042"]);
			expect((await s.get("YC-0042")).state).toBe("IN_REVIEW");
			await expect(s.get("YC-0043")).rejects.toMatchObject({
				code: "NOT_FOUND",
			});
		});

		it("CRM down → the last copy; another shopper → not found", async () => {
			const s = support();
			const created = await s.create(ORDER, {
				idempotencyKey: key(30),
				type: "QUESTION",
				reason: "OTHER",
				message: "Shop cho hỏi khi nào có size M",
			});
			crm.down();
			expect((await s.list(ORDER)).map((r) => r.ref)).toEqual([created.ref]);
			expect((await s.get(created.ref)).state).toBe("RECEIVED");
			expect(
				await codeOf(s.reply(created.ref, { message: "Thêm thông tin" })),
			).toBe("CRM_UNAVAILABLE:503");
			crm.up();
			scope = "guest:" + "b".repeat(64);
			await expect(s.get(created.ref)).rejects.toMatchObject({
				code: "NOT_FOUND",
			});
			// recover by key works only for the owner.
			scope = "guest:" + "a".repeat(64);
			expect((await s.recover(ORDER, key(30))).ref).toBe(created.ref);
		});
	});

	describe("the cancel form → webCancelOrder (QĐ18)", () => {
		const cancel = (k = key(40)) => ({
			idempotencyKey: k,
			type: "CANCEL",
			reason: "CHANGED_MIND",
			message: "Em đặt nhầm màu ạ",
		});
		beforeEach(() => {
			order.status = "Confirmed";
		});

		it("already with a carrier → the CRM's cancel request, shown as received (existing wording)", async () => {
			crm.state.cancelOutcomes.set(ORDER, {
				cancelled: false,
				requestRef: "YC-0100",
			});
			const r = await support().create(ORDER, cancel());
			expect(r).toMatchObject({
				ref: "YC-0100",
				type: "CANCEL",
				state: "RECEIVED",
			});
			const sent = ops("webCancelOrder")[0];
			expect(sent.body).toEqual({
				note: "Lý do: Thay đổi nhu cầu. Em đặt nhầm màu ạ",
			});
			expect(sent.headers["idempotency-key"]).toMatch(/^[0-9a-f]{64}$/);
			expect(serviceRequestSchema.safeParse(r).success).toBe(true);
		});

		// webCancelOrder has no reason field: a chosen reason reaches staff in Vietnamese, "Lý do khác" adds nothing.
		it.each([
			["OTHER", "Em đặt nhầm màu ạ"],
			["DUPLICATE", "Lý do: Đặt trùng đơn. Em đặt nhầm màu ạ"],
			[
				"ADDRESS_CHANGE",
				"Lý do: Cần đổi thông tin nhận hàng. Em đặt nhầm màu ạ",
			],
		])("reason %s → the note staff read has no code", async (reason, note) => {
			crm.state.cancelOutcomes.set(ORDER, {
				cancelled: false,
				requestRef: "YC-0104",
			});
			await support().create(ORDER, { ...cancel(key(47)), reason });
			expect(ops("webCancelOrder")[0].body).toEqual({ note });
		});

		it("the longest message the form takes reaches staff whole, whatever the reason", async () => {
			crm.state.cancelOutcomes.set(ORDER, { cancelled: true });
			const message = "ạ".repeat(CANCEL_MESSAGE_MAX);
			for (const [i, reason] of [
				"CHANGED_MIND",
				"DUPLICATE",
				"ADDRESS_CHANGE",
				"OTHER",
			].entries())
				await support().create(ORDER, {
					...cancel(key(50 + i)),
					reason,
					message,
				});
			const notes = ops("webCancelOrder").map(
				(x) => (x.body as { note: string }).note,
			);
			expect(notes).toHaveLength(4);
			for (const note of notes) expect(note.endsWith(message)).toBe(true);
		});

		it("a longer message from an older page still fits the CRM's 500 characters", async () => {
			crm.state.cancelOutcomes.set(ORDER, { cancelled: true });
			await support().create(ORDER, {
				...cancel(key(48)),
				message: "a".repeat(900),
			});
			const { note } = ops("webCancelOrder")[0].body as { note: string };
			expect(note).toHaveLength(500);
			expect(note).toMatch(/^Lý do: Thay đổi nhu cầu\. a+$/);
		});

		it("not with a carrier yet → cancelled at once: a closed case, never sent again", async () => {
			crm.state.cancelOutcomes.set(ORDER, { cancelled: true });
			const s = support();
			const r = await s.create(ORDER, cancel(key(41)));
			expect(r.ref).toMatch(/^HUY-/);
			expect(r.state).toBe("RESOLVED");
			expect((await s.get(r.ref)).state).toBe("RESOLVED");
			expect((await s.list(ORDER)).map((x) => x.ref)).toContain(r.ref);
			expect(await codeOf(s.cancel(r.ref))).toBe("NOT_ELIGIBLE:409");
			// The same form sent again (lost answer, double tap): the stored case, no second call.
			expect((await s.create(ORDER, cancel(key(41)))).ref).toBe(r.ref);
			expect(ops("webCancelOrder")).toHaveLength(1);
		});

		it("409 request_in_progress → waits Retry-After, resends under the same key, the case is created (Task 534)", async () => {
			crm.state.cancelOutcomes.set(ORDER, {
				cancelled: false,
				requestRef: "YC-0102",
			});
			crm.script("webCancelOrder", {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 1,
			});
			const r = await support().create(ORDER, cancel(key(45)));
			expect(r.ref).toBe("YC-0102");
			const calls = ops("webCancelOrder");
			expect(calls).toHaveLength(2);
			expect(calls[1].headers["idempotency-key"]).toBe(
				calls[0].headers["idempotency-key"],
			);
		});

		it("409 request_in_progress on every send → 1 + 3 sends, same key, then «try later» 503; the same form later still lands (Task 534)", async () => {
			crm.state.cancelOutcomes.set(ORDER, {
				cancelled: false,
				requestRef: "YC-0103",
			});
			const busy = {
				kind: "error",
				status: 409,
				error: "request_in_progress",
				retryAfter: 1,
			} as const;
			crm.script("webCancelOrder", busy, busy, busy, busy);
			expect(await codeOf(support().create(ORDER, cancel(key(46))))).toBe(
				"CRM_UNAVAILABLE:503",
			);
			const keys = ops("webCancelOrder").map(
				(x) => x.headers["idempotency-key"],
			);
			expect(keys).toHaveLength(4);
			expect(new Set(keys).size).toBe(1);
			expect((await support().create(ORDER, cancel(key(46)))).ref).toBe(
				"YC-0103",
			);
		}, 20_000);

		it("delivered at the CRM → not eligible; CRM down → 503, same key later → the CRM's stored answer", async () => {
			crm.state.cancelOutcomes.set(ORDER, {
				status: 422,
				error: "cannot_cancel",
			});
			expect(await codeOf(support().create(ORDER, cancel(key(42))))).toBe(
				"NOT_ELIGIBLE:409",
			);
			crm.state.cancelOutcomes.set(ORDER, {
				cancelled: false,
				requestRef: "YC-0101",
			});
			crm.down();
			expect(await codeOf(support().create(ORDER, cancel(key(43))))).toBe(
				"CRM_UNAVAILABLE:503",
			);
			crm.up();
			// The CRM wrote but the answer was lost: the same form again → same key → the CRM's stored answer.
			crm.script("webCancelOrder", { kind: "lose-answer" });
			expect(await codeOf(support().create(ORDER, cancel(key(44))))).toBe(
				"CRM_UNAVAILABLE:503",
			);
			const r = await support().create(ORDER, cancel(key(44)));
			expect(r.ref).toBe("YC-0101");
			const keys = ops("webCancelOrder").map(
				(x) => x.headers["idempotency-key"],
			);
			expect(keys.at(-1)).toBe(keys.at(-2));
		});
	});

	describe("exchange eligibility from the CRM (webGetOrder)", () => {
		it("inside the window: what is left per line, the CRM's deadline and window", async () => {
			crm.state.orderViews.set(
				ORDER,
				orderView({
					lines: orderView().lines.map((l, i) => ({
						...l,
						exchangeableQty: i === 0 ? 1 : l.exchangeableQty,
					})),
				}),
			);
			const e = await support().exchangeEligibility(ORDER);
			expect(e).toMatchObject({
				eligible: true,
				windowDays: 7,
				lines: [
					{ variantId: W1, purchased: 2, requested: 1, remaining: 1 },
					{ variantId: W2, purchased: 1, requested: 0, remaining: 1 },
				],
			});
			expect(e.deadline).toBe(
				new Date(
					Date.parse(crm.state.orderViews.get(ORDER)?.exchangeUntil as string),
				).toISOString(),
			);
		});

		it("past the deadline → EXPIRED; not delivered → NOT_DELIVERED; nothing left → NOTHING_LEFT; CRM down → 503", async () => {
			crm.state.orderViews.set(
				ORDER,
				orderView({ exchangeUntil: new Date(Date.now() - 1000).toISOString() }),
			);
			expect((await support().exchangeEligibility(ORDER)).reason).toBe(
				"EXPIRED",
			);
			forgetOrderViews();
			crm.state.orderViews.set(
				ORDER,
				orderView({ deliveredAt: undefined, exchangeUntil: undefined }),
			);
			expect((await support().exchangeEligibility(ORDER)).reason).toBe(
				"NOT_DELIVERED",
			);
			forgetOrderViews();
			crm.state.orderViews.set(
				ORDER,
				orderView({
					lines: orderView().lines.map((l) => ({ ...l, exchangeableQty: 0 })),
				}),
			);
			const none = await support().exchangeEligibility(ORDER);
			expect(none).toMatchObject({ eligible: false, reason: "NOTHING_LEFT" });
			forgetOrderViews();
			crm.down();
			expect(await codeOf(support().exchangeEligibility(ORDER))).toBe(
				"CRM_UNAVAILABLE:503",
			);
		});
	});

	describe("photos", () => {
		it("CRM down → 503, no photo kept; the 4th waiting photo is refused before the CRM is asked", async () => {
			const s = support();
			crm.down();
			expect(await codeOf(s.upload(ORDER, "image/jpeg", photo))).toBe(
				"CRM_UNAVAILABLE:503",
			);
			expect(await s.uploads(ORDER)).toEqual([]);
			crm.up();
			for (let i = 0; i < 3; i++) await s.upload(ORDER, "image/jpeg", photo);
			const asked = ops("webUploadRequestFile").length;
			expect(await codeOf(s.upload(ORDER, "image/jpeg", photo))).toBe(
				"ATTACHMENT_LIMIT:429",
			);
			expect(ops("webUploadRequestFile")).toHaveLength(asked);
		});

		it("a photo kept before the switch (no CRM id) cannot go with a CRM request", async () => {
			const old = await support(false).upload(ORDER, "image/jpeg", photo);
			expect(
				await codeOf(
					support().create(ORDER, {
						...exchange([old.ref], key(50)),
					}),
				),
			).toBe("INVALID_ATTACHMENT:400");
			expect(ops("webCreateRequest")).toHaveLength(0);
		});
	});

	it("review fixes: order not at the CRM yet (404) or a key problem (401) → try later; a cancel resent after the CRM cancelled reaches it; the same words to a new staff question are a new answer", async () => {
		const s = support();
		crm.state.orderViews.delete(ORDER);
		expect(
			await codeOf(
				s.create(ORDER, {
					idempotencyKey: key(70),
					type: "QUESTION",
					reason: "OTHER",
					message: "Shop cho hỏi khi nào giao ạ",
				}),
			),
		).toBe("CRM_UNAVAILABLE:503");
		crm.state.orderViews.set(ORDER, orderView());
		crm.script("webCreateRequest", {
			kind: "error",
			status: 401,
			error: "unauthenticated",
		});
		expect(
			await codeOf(
				s.create(ORDER, {
					idempotencyKey: key(71),
					type: "QUESTION",
					reason: "OTHER",
					message: "Shop cho hỏi khi nào giao ạ",
				}),
			),
		).toBe("CRM_UNAVAILABLE:503");
		expect(
			await codeOf(
				s.create(ORDER, {
					idempotencyKey: key(72),
					type: "CANCEL",
					reason: "CHANGED_MIND",
					message: "Em đặt nhầm màu ạ",
				}),
			),
		).toBe("CRM_UNAVAILABLE:503"); // order unknown to the fake's cancel → 404 → later
		// The CRM cancelled, the answer was lost, the page now says Cancelled: the resend still gets the CRM's answer.
		crm.state.cancelOutcomes.set(ORDER, { cancelled: true });
		crm.script("webCancelOrder", { kind: "lose-answer" });
		const cancel = {
			idempotencyKey: key(73),
			type: "CANCEL",
			reason: "CHANGED_MIND",
			message: "Em đặt nhầm màu ạ",
		};
		order.status = "Confirmed";
		expect(await codeOf(s.create(ORDER, cancel))).toBe("CRM_UNAVAILABLE:503");
		order.status = "Cancelled";
		expect((await s.create(ORDER, cancel)).state).toBe("RESOLVED");
		// Two rounds of "needs info", the same short answer twice: two messages at the CRM.
		const q = await s.create(ORDER, {
			idempotencyKey: key(74),
			type: "QUESTION",
			reason: "OTHER",
			message: "Shop cho hỏi khi nào giao ạ",
		});
		const at = crm.state.requests.get(ORDER)?.find((r) => r.ref === q.ref);
		if (!at) throw new Error("no request");
		const ask = (n: number) => {
			at.status = "needs_info";
			at.messages.push({
				id: `7e570000-0000-4000-8000-00000000000${n}`,
				from: "staff",
				body: `Câu hỏi ${n} của shop`,
				createdAt: new Date().toISOString(),
			});
		};
		ask(1);
		await s.reply(q.ref, { message: "Dạ vâng ạ" });
		ask(2);
		await s.reply(q.ref, { message: "Dạ vâng ạ" });
		expect(at.messages.filter((m) => m.from === "customer")).toHaveLength(2);
	});

	it("without the CRM the attachments table keeps its 6 columns (the live website and a rollback insert 6 values)", async () => {
		await support(false).upload(ORDER, "image/jpeg", photo);
		const db = new Database(join(dir, "commerce.sqlite"));
		const cols = (
			db.prepare("PRAGMA table_info(support_attachments)").all() as {
				name: string;
			}[]
		).map((c) => c.name);
		db.close();
		expect(cols).not.toContain("crmFileId");
		expect(cols).toHaveLength(6);
	});

	it("an order that is not a CRM order keeps the website's own requests (no CRM call)", async () => {
		order.source = LEGACY_SOURCE;
		const s = support();
		const r = await s.create(ORDER, {
			idempotencyKey: key(60),
			type: "QUESTION",
			reason: "OTHER",
			message: "Shop cho hỏi khi nào có size M",
		});
		expect(r.ref).toMatch(/^REQ-/);
		expect(await s.list(ORDER)).toHaveLength(1);
		expect(crm.requests).toHaveLength(0);
	});
});

describe("mapping", () => {
	it("CRM request → the website's strict request; unknown words fall back, return is left out", () => {
		const base: CrmSchemas["WebCustomerRequest"] = {
			ref: "YC-1",
			kind: "exchange",
			reason: "SOMETHING_NEW",
			message: "m",
			status: "confirmed",
			lines: [
				{ variantId: V1, qty: 1, reason: "BRAND_NEW", wantVariantId: V2 },
				{ variantId: "not-a-uuid", qty: 1, reason: "FIT" },
			],
			fileCount: 0,
			shipBack: {
				address: "12 Phố Huế",
				packageCode: "GOI-1",
				deadline: "2026-12-01T23:59:59+07:00",
			},
			outcome: {},
			messages: [],
			createdAt: "2026-11-25T08:00:00+07:00",
			updatedAt: "2026-11-25T09:00:00+07:00",
		};
		const m = mapCrmRequest(base, ORDER, []);
		expect(serviceRequestSchema.safeParse(m).success).toBe(true);
		expect(m).toMatchObject({
			reason: "OTHER",
			state: "CONFIRMED",
			items: [{ variantId: W1, quantity: 1, wantVariantId: W2 }],
			shipBack: { deadline: "2026-12-01T16:59:59.000Z" },
			createdAt: "2026-11-25T01:00:00.000Z",
		});
		expect(m?.outcome).toBeUndefined();
		expect(mapCrmRequest({ ...base, kind: "return" }, ORDER, [])).toBeNull();
		expect(
			mapCrmRequest({ ...base, status: "weird" as "received" }, ORDER, []),
		).toBeNull();
	});

	it("website form → CRM body; a non-CRM variant → null", () => {
		expect(
			toCrmRequest(
				{
					type: "QUESTION",
					reason: "OTHER",
					message: "hello",
					items: [{ variantId: W1, quantity: 1 }],
				},
				[],
			),
		).toEqual({
			kind: "question",
			reason: "OTHER",
			message: "hello",
			lines: [{ variantId: V1, qty: 1, reason: "OTHER" }],
		});
		expect(
			toCrmRequest(
				{
					type: "QUESTION",
					reason: "OTHER",
					message: "hello",
					items: [{ variantId: `${LEGACY_SOURCE}-12`, quantity: 1 }],
				},
				[],
			),
		).toBeNull();
	});

	it("refusal codes", () => {
		expect(requestErrorOf("duplicate_open")).toEqual({
			code: "NOT_ELIGIBLE",
			status: 409,
		});
		expect(requestErrorOf("body_too_large").status).toBe(413);
		expect(requestErrorOf("not_found").status).toBe(404);
	});
});
