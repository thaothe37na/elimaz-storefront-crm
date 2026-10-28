import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NhanhError } from "../src/server/nhanh/client";
import type { NhanhSettings } from "../src/server/nhanh/config";
import { mapOrderProjection } from "../src/server/nhanh/mapping";
import {
	markOrdersDeleted,
	markPartialReturn,
	partialReturnOrderId,
	readOrderProjection,
	reconcileOrders,
	saveOrderProjection,
} from "../src/server/nhanh/orders";
import { createNhanhStore } from "../src/server/nhanh/store";
import { receiveWebhook } from "../src/server/nhanh/webhook";

const store = async () =>
	createNhanhStore(await mkdtemp(join(tmpdir(), "elimaz-orders-")));
const order = (
	id: number,
	appOrderId: string,
	status: number,
	updatedAt: number,
) =>
	mapOrderProjection({
		info: { id, status, updatedAt },
		channel: { appOrderId },
	});
const settings = { depotId: 228219 } as NhanhSettings;

describe("website order tracking from Nhanh", () => {
	it("keeps the newest update of this website's orders only", async () => {
		const s = await store();
		expect(saveOrderProjection(s, order(9001, "ELIMAZ-A", 59, 200))).toBe(true);
		expect(saveOrderProjection(s, order(9001, "ELIMAZ-A", 56, 100))).toBe(
			false,
		);
		expect(saveOrderProjection(s, order(9002, "FB-1", 60, 300))).toBe(false);
		expect(readOrderProjection(s, "ELIMAZ-A")?.status).toBe("InTransit");
		expect(readOrderProjection(s, "FB-1")).toBeNull();
	});
	it("never lets another Nhanh order with the same appOrderId (a return) replace the original", async () => {
		const s = await store();
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 60, 100));
		expect(saveOrderProjection(s, order(9555, "ELIMAZ-A", 54, 500))).toBe(
			false,
		);
		expect(readOrderProjection(s, "ELIMAZ-A")).toMatchObject({
			sourceOrderId: 9001,
			status: "Delivered",
		});
	});
	it("shows a deleted order as under review, once, and ignores later updates", async () => {
		const s = await store();
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 56, 100));
		// A projection stored before the id index existed is still found.
		s.setState(
			"order:ELIMAZ-B",
			JSON.stringify(order(9002, "ELIMAZ-B", 56, 100)),
		);
		expect(markOrdersDeleted(s, [9001, 9002, 7777], 5000)).toEqual([
			"ELIMAZ-A",
			"ELIMAZ-B",
		]);
		expect(markOrdersDeleted(s, [9001])).toEqual([]);
		expect(readOrderProjection(s, "ELIMAZ-A")).toMatchObject({
			status: "ProcessingReview",
			deletedAt: 5000,
		});
		expect(saveOrderProjection(s, order(9001, "ELIMAZ-A", 60, 900))).toBe(
			false,
		);
	});
	it("records a partial return on the original website order and keeps it on later updates", async () => {
		const s = await store();
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 60, 100));
		const event = {
			info: { id: 9600, status: 54 },
			originalOrder: { id: 9001, channel: { appOrderId: "ELIMAZ-A" } },
		};
		expect(partialReturnOrderId(event)).toBe("ELIMAZ-A");
		expect(
			partialReturnOrderId({ originalOrder: { id: 1, channel: {} } }),
		).toBeNull();
		expect(markPartialReturn(s, event, 7000)).toBe(true);
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 60, 200));
		expect(readOrderProjection(s, "ELIMAZ-A")?.partialReturnAt).toBe(7000);
	});
	it("does not store another channel's partial return (data minimisation)", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-orders-"));
		const token = "v".repeat(32);
		const send = (appOrderId: string) =>
			receiveWebhook(
				new Request("https://shop.test/integrations/nhanh/webhook", {
					method: "POST",
					headers: { Authorization: token },
					body: JSON.stringify({
						event: "orderPartialReturn",
						businessId: 220244,
						data: {
							info: { id: 1 },
							shippingAddress: { name: "Khách", mobile: "0900000000" },
							originalOrder: { id: 2, channel: { appOrderId } },
						},
					}),
				}),
				{ token, businessId: 220244, dataDir },
			);
		expect(await send("SHOPEE-1")).toMatchObject({
			status: 200,
			ignored: true,
		});
		expect(await send("ELIMAZ-A")).toMatchObject({ status: 200 });
		expect((await send("ELIMAZ-A")).ignored).toBeUndefined();
	});
	it("reconciles what webhooks missed: the last 30 days first, then since the last run", async () => {
		const s = await store();
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 54, 100));
		saveOrderProjection(s, order(9002, "ELIMAZ-B", 54, 100));
		const calls: { path: string; filters: Record<string, number> }[] = [];
		const client = {
			async *pages(path: string, filters: Record<string, number>) {
				calls.push({ path, filters });
				if (path === "order/list")
					yield [
						{
							info: { id: 9001, status: 59, updatedAt: 500 },
							channel: { appOrderId: "ELIMAZ-A" },
						},
						{ info: { id: 8000, status: 60, updatedAt: 500 } },
						{ broken: true },
					];
				else yield [{ id: 9002, createdAt: 600 }];
			},
		} as never;
		const now = Date.parse("2026-10-28T10:00:00Z"),
			to = now / 1000;
		expect(await reconcileOrders(client, settings, s, now)).toEqual({
			updated: 1,
			deleted: ["ELIMAZ-B"],
		});
		expect(calls[0]).toEqual({
			path: "order/list",
			filters: {
				updatedAtFrom: to - 30 * 86400,
				updatedAtTo: to,
				depotIds: [228219],
			},
		});
		expect(calls[1]).toEqual({
			path: "order/deleted",
			filters: { createdAtFrom: to - 30 * 86400, createdAtTo: to },
		});
		expect(readOrderProjection(s, "ELIMAZ-A")?.status).toBe("InTransit");
		expect(readOrderProjection(s, "ELIMAZ-B")?.status).toBe("ProcessingReview");
		// Within 10 minutes: nothing; after: only since the last run (5 minutes overlap).
		await reconcileOrders(client, settings, s, now + 60000);
		expect(calls).toHaveLength(2);
		await reconcileOrders(client, settings, s, now + 11 * 60000);
		expect(calls[2].filters.updatedAtFrom).toBe(to - 300);
	});
	it("still reconciles statuses when the app may not read the deleted-orders log, and retries it daily", async () => {
		const s = await store();
		saveOrderProjection(s, order(9001, "ELIMAZ-A", 54, 100));
		const paths: string[] = [];
		const client = {
			async *pages(path: string) {
				paths.push(path);
				if (path === "order/deleted") throw new NhanhError("ERR_403");
				yield [
					{
						info: { id: 9001, status: 56, updatedAt: 500 },
						channel: { appOrderId: "ELIMAZ-A" },
					},
				];
			},
		} as never;
		const now = Date.parse("2026-10-28T10:00:00Z");
		expect(await reconcileOrders(client, settings, s, now)).toEqual({
			updated: 1,
			deleted: [],
		});
		expect(readOrderProjection(s, "ELIMAZ-A")?.status).toBe("Preparing");
		await reconcileOrders(client, settings, s, now + 11 * 60000);
		expect(paths).toEqual(["order/list", "order/deleted", "order/list"]);
		await reconcileOrders(client, settings, s, now + 86400000);
		expect(paths.at(-1)).toBe("order/deleted");
	});
});
