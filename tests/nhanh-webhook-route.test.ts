import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const sent: string[] = [];
vi.mock("../src/server/notify/telegram", async (original) => ({
	...(await original<typeof import("../src/server/notify/telegram")>()),
	notifyStaff: async (text: string) => {
		sent.push(text);
		return true;
	},
}));

afterEach(() => {
	vi.unstubAllEnvs();
});

it("answers 401 to a wrong verify token and alerts staff once when they spike", async () => {
	const { POST } = await import("../src/app/integrations/nhanh/webhook/route");
	const { resetWebhookAuthFailures } = await import(
		"../src/server/nhanh/alerts"
	);
	resetWebhookAuthFailures();
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-webhook-route-"));
	for (const [k, v] of Object.entries({
		NHANH_APP_ID: "78607",
		NHANH_BUSINESS_ID: "220244",
		NHANH_SECRET_KEY: "nhanh-app-secret",
		NHANH_DEPOT_ID: "228219",
		NHANH_SHIP_CONNECTION: "2",
		NHANH_WEBHOOK_TOKEN: "v".repeat(32),
		NHANH_DATA_DIR: dataDir,
	}))
		vi.stubEnv(k, v);
	const post = (token: string) =>
		POST(
			new Request("https://elimaz.test/integrations/nhanh/webhook", {
				method: "POST",
				headers: { Authorization: token },
				body: JSON.stringify({ event: "webhooksEnabled" }),
			}),
		);
	expect((await post("v".repeat(32))).status).toBe(200);
	for (let i = 0; i < 20; i++)
		expect((await post(`guess-${i}`)).status).toBe(401);
	expect(sent).toHaveLength(0);
	for (let i = 0; i < 30; i++) await post(`guess-more-${i}`);
	expect(sent).toHaveLength(1);
	expect(sent[0]).toContain("sai mã xác thực");
	resetWebhookAuthFailures();
});
