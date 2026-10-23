import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createEngagement } from "../src/server/engagement/store";

async function store() {
	return createEngagement({ dataDir: await mkdtemp(join(tmpdir(), "eng-")) });
}
const proof = { orderRef: "TEST-1", size: "M", color: "Đen", delivered: true };
describe("engagement store (spec 22/Q02)", () => {
	it("keeps a per-account wishlist, merges without duplicates and removes", async () => {
		const s = await store();
		s.addWishlist("c1", [
			{ slug: "chan-vay-chu-a-xoe", variantId: "v1" },
			{ slug: "so-mi-co-duc-dai-tay", variantId: "v2" },
		]);
		s.addWishlist("c1", { slug: "chan-vay-chu-a-xoe", variantId: "v1" });
		expect(
			s
				.wishlist("c1")
				.map((x) => x.slug)
				.sort(),
		).toEqual(["chan-vay-chu-a-xoe", "so-mi-co-duc-dai-tay"]);
		expect(s.wishlist("c2")).toEqual([]);
		s.removeWishlist("c1", "chan-vay-chu-a-xoe");
		expect(s.wishlist("c1").map((x) => x.slug)).toEqual([
			"so-mi-co-duc-dai-tay",
		]);
		expect(() =>
			s.addWishlist("c1", { slug: "../x", variantId: "v" }),
		).toThrow();
	});
	it("only accepts reviews from delivered purchases, once, and hides them until approved", async () => {
		const s = await store();
		const input = {
			slug: "chan-vay-chu-a-xoe",
			variantId: "v1",
			rating: 5,
			fit: "TRUE",
			heightCm: 160,
			body: "Vải đứng form, mặc đi làm rất ổn.",
		};
		expect(() =>
			s.createReview({ id: "c1", name: "Lan" }, input, {
				...proof,
				delivered: false,
			}),
		).toThrow("NOT_ELIGIBLE");
		const { id } = s.createReview(
			{ id: "c1", name: "Nguyễn Thị Lan" },
			input,
			proof,
		);
		expect(() =>
			s.createReview({ id: "c1", name: "Nguyễn Thị Lan" }, input, proof),
		).toThrow("ALREADY_REVIEWED");
		expect(s.reviewSummary("chan-vay-chu-a-xoe")).toMatchObject({
			count: 0,
			average: null,
		});
		s.moderateReview(id, "APPROVED");
		const summary = s.reviewSummary("chan-vay-chu-a-xoe");
		expect(summary).toMatchObject({
			count: 1,
			average: 5,
			fit: { SMALL: 0, TRUE: 1, LARGE: 0 },
		});
		expect(summary.reviews[0]).toMatchObject({
			authorName: "N. Lan",
			size: "M",
			color: "Đen",
			heightCm: 160,
		});
	});
	it("records newsletter consent without revealing whether an email existed", async () => {
		const s = await store();
		expect(s.subscribe({ email: "Khach@Example.com", consent: true })).toEqual({
			subscribed: true,
		});
		expect(s.subscribe({ email: "khach@example.com", consent: true })).toEqual({
			subscribed: true,
		});
		expect(() => s.subscribe({ email: "khach@example.com" })).toThrow();
		expect(() => s.unsubscribe("short")).toThrow("INVALID_TOKEN");
	});
});
