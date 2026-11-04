import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	createFeedback,
	FEEDBACK_PER_HOUR,
} from "../src/server/feedback/store";

const store = () =>
	createFeedback({ dataDir: mkdtempSync(join(tmpdir(), "feedback-")) });
const valid = {
	topic: "website",
	mood: 3,
	body: "Trên điện thoại khó tìm nút đổi size trong giỏ.",
	contact: "0912345678",
	consent: true,
	page: "/gio-hang",
};

it("stores a feedback with only topic, text and consent required; optional fields stay empty", () => {
	const s = store();
	s.submit(
		{
			topic: "product",
			body: "Mong có thêm size XL cho sơ mi.",
			consent: true,
		},
		{ client: "1.2.3.4" },
	);
	const { items, counts } = s.list();
	expect(items).toHaveLength(1);
	expect(items[0]).toMatchObject({ topic: "product", state: "new" });
	expect(items[0].contact).toBeUndefined();
	expect(counts).toEqual({ new: 1 });
});
it("refuses too short text, a missing consent and pages from other sites", () => {
	const s = store();
	expect(() => s.submit({ ...valid, body: "ngắn" }, { client: "a" })).toThrow();
	expect(() =>
		s.submit({ ...valid, consent: false }, { client: "a" }),
	).toThrow();
	expect(() =>
		s.submit({ ...valid, page: "https://evil.example" }, { client: "a" }),
	).toThrow();
});
it("drops a filled honeypot silently and limits each client to 5 an hour", () => {
	const s = store();
	expect(
		s.submit({ ...valid, website: "http://spam" }, { client: "b" }),
	).toEqual({ ok: true });
	expect(s.list().items).toHaveLength(0);
	const now = Date.now();
	for (let i = 0; i < FEEDBACK_PER_HOUR; i++)
		s.submit(valid, { client: "c" }, now + i);
	expect(() => s.submit(valid, { client: "c" }, now + 10)).toThrow("TOO_MANY");
	// Another client, or the same one an hour later, may still send.
	s.submit(valid, { client: "d" }, now + 10);
	s.submit(valid, { client: "c" }, now + 3_600_001);
	expect(s.list().items).toHaveLength(FEEDBACK_PER_HOUR + 2);
});
it("lets staff filter, change the state and keep an internal note", () => {
	const s = store();
	s.submit(valid, { client: "e" });
	s.submit({ ...valid, topic: "delivery" }, { client: "e" });
	const [first] = s.list({ topic: "delivery" }).items;
	const seen = s.update({
		id: first.id,
		state: "seen",
		note: "Đã gọi lại khách",
	});
	expect(seen).toMatchObject({ state: "seen", note: "Đã gọi lại khách" });
	expect(s.update({ id: first.id, state: "answered" }).note).toBe(
		"Đã gọi lại khách",
	);
	expect(s.list({ state: "new" }).items).toHaveLength(1);
	expect(s.list().counts).toEqual({ new: 1, answered: 1 });
	expect(() => s.update({ id: crypto.randomUUID(), state: "seen" })).toThrow(
		"NOT_FOUND",
	);
});

describe("feedback links from the shopping flow", () => {
	it("open on a known topic and fall back to Sản phẩm otherwise", async () => {
		const { feedbackTopic } = await import("../src/features/feedback/topics");
		expect(feedbackTopic("website")).toBe("website");
		expect(feedbackTopic("delivery")).toBe("delivery");
		expect(feedbackTopic("spam")).toBe("product");
		expect(feedbackTopic("")).toBe("product");
		expect(feedbackTopic(undefined)).toBe("product");
	});
});
it("keeps a full website order code (ELIMAZ- and a 36-character id, 43 characters)", () => {
	const s = store();
	const orderRef = "ELIMAZ-0f8fad5b-d9cb-469f-a165-70867728950e";
	s.submit({ ...valid, orderRef }, { client: "5.6.7.8" });
	expect(s.list().items[0].orderRef).toBe(orderRef);
	expect(() =>
		s.submit({ ...valid, orderRef: "x".repeat(65) }, { client: "5.6.7.9" }),
	).toThrow();
});
