import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
	resetWebhookAuthFailures,
	syncOutcome,
	tokenCheck,
	webhookAuthFailed,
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

it("alerts staff when webhook auth failures spike (over 20 in 10 minutes), at most once an hour", async () => {
	resetWebhookAuthFailures();
	const s = await store();
	const sent: string[] = [];
	const notify = async (t: string) => sent.push(t);
	const t0 = Date.parse("2026-10-31T03:00:00Z");
	// 20 in 10 minutes is not yet a spike; scattered failures never add up.
	for (let i = 0; i < 20; i++) webhookAuthFailed(s, t0 + i * 1000, notify);
	expect(sent).toHaveLength(0);
	expect(webhookAuthFailed(s, t0 + 21_000, notify)).toBe(true);
	expect(sent).toHaveLength(1);
	expect(sent[0]).toContain("NHANH_WEBHOOK_TOKEN");
	// The flood goes on: no second message within the hour.
	for (let i = 0; i < 200; i++)
		webhookAuthFailed(s, t0 + 30_000 + i * 1000, notify);
	expect(sent).toHaveLength(1);
	// An hour later and still flooding: one more.
	for (let i = 0; i < 21; i++)
		webhookAuthFailed(s, t0 + 3600_000 + 30_000 + i * 1000, notify);
	expect(sent).toHaveLength(2);
	resetWebhookAuthFailures();
});

it("does not alert on scattered webhook auth failures", async () => {
	resetWebhookAuthFailures();
	const s = await store();
	const sent: string[] = [];
	const notify = async (t: string) => sent.push(t);
	const t0 = Date.parse("2026-10-31T03:00:00Z");
	// One a minute for two hours: never more than 10 inside any 10 minutes.
	for (let i = 0; i < 120; i++) webhookAuthFailed(s, t0 + i * 60_000, notify);
	expect(sent).toHaveLength(0);
	expect(s.getState("webhookAuthAlertAt")).toBeNull();
	resetWebhookAuthFailures();
});
