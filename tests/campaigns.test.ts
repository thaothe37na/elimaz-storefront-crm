import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
	campaignInputSchema,
	campaignPreview,
	campaignPrograms,
} from "../src/server/campaigns/rules";
import {
	campaignAudit,
	campaignRevision,
	campaignSnapshot,
	saveCampaign,
	setCampaignState,
} from "../src/server/campaigns/store";

const input = {
	name: "Sale",
	scope: "all" as const,
	targetIds: [],
	percent: 15,
	startsAt: "2026-11-01T00:00:00.000Z",
	endsAt: "2026-11-02T00:00:00.000Z",
	allowCoupon: false,
};
const products = [
	{
		id: "p",
		name: "Skirt",
		categoryId: "c",
		variants: [{ id: "v", unitPrice: 500001 }],
	},
];
describe("website campaigns", () => {
	it("validates integers, times and bounded unique scope targets", () => {
		expect(campaignInputSchema.safeParse(input).success).toBe(true);
		for (const patch of [
			{ percent: 0 },
			{ percent: 99.5 },
			{ endsAt: input.startsAt },
			{ scope: "products", targetIds: [] },
			{ targetIds: ["p"] },
			{ scope: "categories", targetIds: ["c", "c"] },
			{ scope: "products", targetIds: Array(31).fill("p") },
		])
			expect(
				campaignInputSchema.safeParse({ ...input, ...patch }).success,
			).toBe(false);
	});
	it("persists revision and audit atomically, rejects stale edits and enabled edits", () => {
		const dir = mkdtempSync(join(tmpdir(), "campaign-"));
		expect(campaignSnapshot(dir)).toEqual({ revision: 0, campaigns: [] });
		const c = saveCampaign(dir, input, "staff");
		expect(c.state).toBe("draft");
		expect(c.revision).toBe(1);
		expect(() =>
			saveCampaign(dir, { ...input, id: c.id, revision: 0 }, "staff"),
		).toThrow("REVISION_CONFLICT");
		const enabled = setCampaignState(
			dir,
			{ id: c.id, revision: 1, state: "enabled", reason: "Approved" },
			"staff",
		);
		expect(enabled.revision).toBe(2);
		expect(() =>
			saveCampaign(dir, { ...input, id: c.id, revision: 2 }, "staff"),
		).toThrow("INVALID_STATE");
		expect(campaignSnapshot(dir).revision).toBe(2);
		expect(campaignAudit(dir)).toHaveLength(2);
		const db = new Database(join(dir, "commerce.sqlite"));
		db.transaction(() => {
			expect(campaignRevision(dir)).toBe(2);
			expect(campaignSnapshot(dir).revision).toBe(2);
		}).immediate();
		db.exec(
			"CREATE TRIGGER fail_audit BEFORE INSERT ON discount_campaign_audit BEGIN SELECT RAISE(ABORT,'test rollback'); END",
		);
		db.close();
		expect(() =>
			setCampaignState(
				dir,
				{ id: c.id, revision: 2, state: "paused", reason: "Pause" },
				"staff",
			),
		).toThrow();
		expect(campaignSnapshot(dir).revision).toBe(2);
		expect(campaignSnapshot(dir).campaigns[0].state).toBe("enabled");
	});
	it("projects exact scopes on raw prices in the half-open time window and previews drafts", () => {
		const dir = mkdtempSync(join(tmpdir(), "campaign-"));
		const c = saveCampaign(dir, input, "staff");
		const now = Date.parse(input.startsAt);
		expect(campaignPrograms(campaignSnapshot(dir), products, now)).toEqual([]);
		setCampaignState(
			dir,
			{ id: c.id, revision: 1, state: "enabled", reason: "Approved" },
			"staff",
		);
		const snapshot = campaignSnapshot(dir);
		expect(campaignPrograms(snapshot, products, now)[0]).toMatchObject({
			prices: { v: 425001 },
			campaign: { id: c.id, revision: 2, allowCoupon: false },
		});
		expect(
			campaignPrograms(snapshot, products, Date.parse(input.endsAt)),
		).toEqual([]);
		expect(
			campaignPrograms(
				{
					...snapshot,
					campaigns: [
						{
							...snapshot.campaigns[0],
							scope: "categories",
							targetIds: ["other"],
						},
					],
				},
				products,
				now,
			),
		).toEqual([]);
		for (const [scope, targetIds] of [
			["products", ["p"]],
			["categories", ["c"]],
		] as const)
			expect(
				campaignPrograms(
					{
						...snapshot,
						campaigns: [
							{ ...snapshot.campaigns[0], scope, targetIds: [...targetIds] },
						],
					},
					products,
					now,
				)[0].prices,
			).toEqual({ v: 425001 });
		expect(campaignPrograms(snapshot, products, now - 1)).toEqual([]);
		expect(campaignPreview(input, products, 2)).toMatchObject({
			modelCount: 1,
			variantCount: 1,
			revision: 2,
			samples: [
				{
					id: "p",
					name: "Skirt",
					variantId: "v",
					listPrice: 500001,
					salePrice: 425001,
				},
			],
		});
	});
});
describe("deleting a campaign", () => {
	it("only when not running, with the current revision, and kept in the audit", async () => {
		const { deleteCampaign } = await import("../src/server/campaigns/store");
		const dir = mkdtempSync(join(tmpdir(), "campaign-del-"));
		const c = saveCampaign(dir, input, "staff");
		setCampaignState(
			dir,
			{ id: c.id, revision: 1, state: "enabled", reason: "Go" },
			"staff",
		);
		expect(() =>
			deleteCampaign(dir, { id: c.id, revision: 2, reason: "Bỏ" }, "staff"),
		).toThrow("INVALID_STATE");
		setCampaignState(
			dir,
			{ id: c.id, revision: 2, state: "paused", reason: "Dừng" },
			"staff",
		);
		expect(() =>
			deleteCampaign(dir, { id: c.id, revision: 2, reason: "Bỏ" }, "staff"),
		).toThrow("REVISION_CONFLICT");
		expect(() =>
			deleteCampaign(dir, { id: c.id, revision: 3, reason: "" }, "staff"),
		).toThrow("INVALID_INPUT");
		expect(
			deleteCampaign(dir, { id: c.id, revision: 3, reason: "Bỏ" }, "staff"),
		).toEqual({
			id: c.id,
			revision: 4,
		});
		expect(campaignSnapshot(dir).campaigns).toEqual([]);
		expect(campaignAudit(dir)[0]).toMatchObject({
			action: "campaign.delete",
			detail: { reason: "Bỏ", after: null },
		});
		expect(() =>
			deleteCampaign(dir, { id: c.id, revision: 4, reason: "Bỏ" }, "staff"),
		).toThrow("NOT_FOUND");
	});
});
