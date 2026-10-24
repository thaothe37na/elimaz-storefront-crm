import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createHandler } from "../src/server/commerce/http";
import {
	listContactRequests,
	markContactHandled,
} from "../src/server/contact/service";

const origin = "http://127.0.0.1:4175";
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});
it("accepts general contact requests, returns only a reference and throttles repeats", async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-contact-"));
	const handle = createHandler({
		mode: "fixture",
		deployment: "staging",
		origin,
		dataDir,
	});
	const cookie = (
		await handle(new Request(origin + "/commerce/v1/categories"), [
			"categories",
		])
	).headers
		.get("set-cookie")!
		.split(";")[0];
	const post = (body: unknown, from = origin) =>
		handle(
			new Request(origin + "/commerce/v1/contact-requests", {
				method: "POST",
				headers: {
					Origin: from,
					Cookie: cookie,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(body),
			}),
			["contact-requests"],
		);
	const valid = {
		name: "Khách thử",
		mobile: "0900000000",
		message: "Tôi cần tư vấn size chân váy.",
		consent: true,
	};
	expect((await post({ ...valid, consent: false })).status).toBe(400);
	expect((await post(valid, "https://evil.test")).status).toBe(403);
	const first = await post({ ...valid, orderRef: "ELIMAZ-1" });
	expect(first.status).toBe(200);
	const data = (await first.json()).data;
	expect(data).toEqual({
		ref: expect.stringMatching(/^LH-[0-9A-F]{8}$/),
		state: "RECEIVED",
	});
	expect(JSON.stringify(data)).not.toContain("0900000000");
	const alerts: string[] = [];
	vi.stubEnv("TELEGRAM_BOT_TOKEN", "1:x");
	vi.stubEnv("TELEGRAM_CHAT_ID", "-1");
	vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
		alerts.push(JSON.parse(String(init.body)).text);
		return new Response("{}");
	});
	// A retry of the same message (lost response) returns the same reference, stores nothing new and does not
	// alert staff again.
	const again = (await (await post({ ...valid, orderRef: "ELIMAZ-1" })).json())
		.data;
	expect(again).toEqual(data);
	expect(alerts).toHaveLength(0);
	await post({ ...valid, message: valid.message + " Lần 2." });
	expect(alerts).toHaveLength(1);
	await post({ ...valid, message: valid.message + " Lần 3." });
	expect(
		(await post({ ...valid, message: valid.message + " Lần 4." })).status,
	).toBe(429);
	const list = listContactRequests(dataDir);
	expect(list).toHaveLength(3);
	expect(list.find((c) => c.ref === data.ref)).toMatchObject({
		name: "Khách thử",
		orderRef: "ELIMAZ-1",
		handled: false,
	});
	expect(markContactHandled(dataDir, data.ref)).toBe(true);
	expect(markContactHandled(dataDir, data.ref)).toBe(false);
});
