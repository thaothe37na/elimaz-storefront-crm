import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
	syncOutcome,
	tokenCheck,
	webhookFailed,
} from "../src/server/nhanh/alerts";
import { createNhanhStore } from "../src/server/nhanh/store";

const store = async () =>
	createNhanhStore(await mkdtemp(join(tmpdir(), "elimaz-alerts-")));

it("tells staff once when sync starts failing and once when it works again", async () => {
	const s = await store();
	const sent: string[] = [];
	const notify = async (t: string) => sent.push(t);
	syncOutcome(s, "", notify);
	syncOutcome(s, "CRM_UNAVAILABLE", notify);
	syncOutcome(s, "CRM_UNAVAILABLE", notify);
	syncOutcome(s, "RATE_LIMITED", notify);
	expect(sent).toHaveLength(1);
	expect(sent[0]).toContain("CRM_UNAVAILABLE");
	syncOutcome(s, "", notify);
	syncOutcome(s, "", notify);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toContain("đồng bộ lại");
	expect(s.getState("lastSyncError")).toBe("");
});

it("warns about the Nhanh token under 30 days and when expired, at most once a day", async () => {
	const s = await store();
	const sent: string[] = [];
	const notify = async (t: string) => sent.push(t);
	const now = Date.parse("2026-10-24T03:00:00Z");
	const inDays = (d: number) => ({ expiredAt: (now + d * 86400000) / 1000 });
	tokenCheck(s, inDays(60), now, notify);
	expect(sent).toHaveLength(0);
	tokenCheck(s, inDays(20.5), now, notify);
	tokenCheck(s, inDays(20.5), now + 3600000, notify);
	expect(sent).toEqual([expect.stringContaining("còn 20 ngày")]);
	tokenCheck(s, inDays(-1), now + 86400000, notify);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toContain("hết hạn");
});

it("tells staff about failed Nhanh events at most once a day", async () => {
	const s = await store();
	const sent: string[] = [];
	const notify = async (t: string) => sent.push(t);
	const now = Date.parse("2026-10-24T03:00:00Z");
	webhookFailed(s, "inventoryChange", now, notify);
	webhookFailed(s, "productUpdate", now + 3600000, notify);
	expect(sent).toEqual([expect.stringContaining("inventoryChange")]);
	webhookFailed(s, "productUpdate", now + 86400000, notify);
	expect(sent).toHaveLength(2);
});
