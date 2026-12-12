import { describe, expect, it } from "vitest";
import {
	turnstileSecret,
	turnstileSiteKey,
	verifyHuman,
} from "../src/server/security/human-check";

const req = (token?: string) =>
	new Request("https://elimaz.com/commerce/v1/checkouts", {
		method: "POST",
		headers: {
			...(token ? { "x-captcha-response": token } : {}),
			"cf-connecting-ip": "203.0.113.7",
		},
	});
const turnstile =
	(success: boolean, seen: URLSearchParams[] = []): typeof fetch =>
	async (_url, init) => {
		seen.push(init?.body as URLSearchParams);
		return Response.json({ success });
	};

describe("Tôi là con người (Cloudflare Turnstile)", () => {
	it("lets everything through while no secret is configured", async () => {
		expect(await verifyHuman(req(), turnstile(false), undefined)).toBe(true);
	});
	it("needs a token once the secret is set", async () => {
		expect(await verifyHuman(req(), turnstile(true), "secret")).toBe(false);
	});
	it("asks Cloudflare with the token and the visitor's IP", async () => {
		const seen: URLSearchParams[] = [];
		expect(await verifyHuman(req("tok"), turnstile(true, seen), "secret")).toBe(
			true,
		);
		expect(seen[0].get("response")).toBe("tok");
		expect(seen[0].get("remoteip")).toBe("203.0.113.7");
		expect(await verifyHuman(req("tok"), turnstile(false), "secret")).toBe(
			false,
		);
	});
	it("fails closed when Cloudflare cannot be reached", async () => {
		const down: typeof fetch = async () => {
			throw new Error("offline");
		};
		expect(await verifyHuman(req("tok"), down, "secret")).toBe(false);
	});
	it("stays off unless both keys are set and differ", () => {
		const env = { ...process.env };
		try {
			process.env.TURNSTILE_SITE_KEY = "";
			process.env.TURNSTILE_SECRET_KEY = "0x4secret";
			expect(turnstileSecret()).toBeUndefined();
			process.env.TURNSTILE_SITE_KEY = "0x4secret";
			expect(turnstileSiteKey()).toBeUndefined();
			process.env.TURNSTILE_SITE_KEY = "0x4site";
			expect(turnstileSecret()).toBe("0x4secret");
			expect(turnstileSiteKey()).toBe("0x4site");
		} finally {
			process.env = env;
		}
	});
});
