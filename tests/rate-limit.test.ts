import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
	onTestFinished,
} from "vitest";
import { createHandler } from "../src/server/commerce/http";
import { PayloadTooLarge, readCapped } from "../src/server/security/body";
import { clientIp, clientKey } from "../src/server/security/client-ip";
import {
	createRateLimiter,
	rateLimits,
	resetRateLimits,
} from "../src/server/security/rate-limit";

const h = (headers: Record<string, string>) => new Headers(headers);

describe("client IP for limits", () => {
	it("trusts cf-connecting-ip over x-forwarded-for, whatever the client puts in x-forwarded-for", () => {
		expect(
			clientIp(
				h({
					"cf-connecting-ip": "203.0.113.7",
					"x-forwarded-for": "198.51.100.1, 203.0.113.7",
				}),
			),
		).toBe("203.0.113.7");
	});
	it("falls back to the first x-forwarded-for value, then one shared unknown bucket", () => {
		expect(clientIp(h({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" }))).toBe(
			"198.51.100.1",
		);
		expect(clientIp(h({}))).toBe("unknown");
	});
	it("ignores anything that is not an IP (no unbounded or forged keys)", () => {
		expect(
			clientIp(
				h({ "cf-connecting-ip": "x".repeat(500), "x-forwarded-for": "evil" }),
			),
		).toBe("unknown");
		expect(
			clientIp(
				h({ "cf-connecting-ip": "not-an-ip", "x-forwarded-for": "192.0.2.4" }),
			),
		).toBe("192.0.2.4");
	});
	it("limits IPv6 per /64 and IPv4 per address", () => {
		expect(clientKey(h({ "cf-connecting-ip": "2001:db8:a:b:1:2:3:4" }))).toBe(
			"2001:db8:a:b::/64",
		);
		expect(clientKey(h({ "cf-connecting-ip": "2001:db8:a:b::9" }))).toBe(
			"2001:db8:a:b::/64",
		);
		expect(clientKey(h({ "cf-connecting-ip": "2001:db8::1" }))).toBe(
			"2001:db8:0:0::/64",
		);
		expect(clientKey(h({ "cf-connecting-ip": "::ffff:203.0.113.9" }))).toBe(
			"203.0.113.9",
		);
		expect(clientKey(h({ "cf-connecting-ip": "203.0.113.9" }))).toBe(
			"203.0.113.9",
		);
		// The exact address stays available for logs and Turnstile.
		expect(clientIp(h({ "cf-connecting-ip": "2001:db8:a:b::9" }))).toBe(
			"2001:db8:a:b::9",
		);
	});
});

describe("rate limiter", () => {
	it("allows the burst, refuses the next and refills over the window", () => {
		let now = 0;
		const limiter = createRateLimiter({
			limit: 3,
			windowMs: 60_000,
			now: () => now,
		});
		expect([1, 2, 3].map(() => limiter.take("a"))).toEqual([true, true, true]);
		expect(limiter.take("a")).toBe(false);
		expect(limiter.take("b")).toBe(true); // other clients are not affected
		now += 19_999;
		expect(limiter.take("a")).toBe(false);
		now += 1; // a third of the window → one request back
		expect(limiter.take("a")).toBe(true);
		expect(limiter.take("a")).toBe(false);
		now += 60_000;
		expect([1, 2, 3, 4].map(() => limiter.take("a"))).toEqual([
			true,
			true,
			true,
			false,
		]);
	});
	it("blocked() reports without spending", () => {
		let now = 0;
		const limiter = createRateLimiter({
			limit: 2,
			windowMs: 1000,
			now: () => now,
		});
		expect(limiter.blocked("a")).toBe(false);
		limiter.take("a");
		expect(limiter.blocked("a")).toBe(false);
		limiter.take("a");
		expect(limiter.blocked("a")).toBe(true);
		expect(limiter.blocked("a")).toBe(true);
		now += 500;
		expect(limiter.blocked("a")).toBe(false);
		expect(limiter.take("a")).toBe(true);
		expect(limiter.blocked("a")).toBe(true);
	});
	it("drops idle buckets and never holds more than maxKeys", () => {
		let now = 0;
		const limiter = createRateLimiter({
			limit: 1,
			windowMs: 1000,
			maxKeys: 3,
			now: () => now,
		});
		for (const k of ["a", "b", "c", "d", "e"]) limiter.take(k);
		expect(limiter.size()).toBe(3);
		// The least recently used went first: "a" starts again with a full bucket, "e" is still spent.
		expect(limiter.take("e")).toBe(false);
		expect(limiter.take("a")).toBe(true);
		now += 1000;
		limiter.take("z");
		expect(limiter.size()).toBe(1);
	});
});

describe("capped body reader", () => {
	it("stops at the byte cap and reports a missing body", async () => {
		const post = (body?: string) =>
			new Request("http://x.test", { method: "POST", body });
		expect((await readCapped(post("hello"), 5))?.toString()).toBe("hello");
		await expect(readCapped(post("hello!"), 5)).rejects.toBeInstanceOf(
			PayloadTooLarge,
		);
		expect(await readCapped(new Request("http://x.test"), 5)).toBeNull();
	});
});

describe("limits on public commerce endpoints", () => {
	const origin = "http://127.0.0.1:4175";
	const recipient = {
		name: "Khách thử",
		mobile: "0900000000",
		address: "Địa chỉ thử nghiệm",
		cityId: 101,
		wardId: 10101,
		locationVersion: "v2",
	};
	const lines = [{ variantId: "test-shirt-pink-m", quantity: 1 }];
	beforeEach(() => resetRateLimits());
	afterEach(() => {
		vi.unstubAllEnvs();
		resetRateLimits();
	});
	async function handler(rateLimit?: boolean) {
		return createHandler({
			mode: "fixture",
			deployment: "staging",
			origin,
			dataDir: await mkdtemp(join(tmpdir(), "elimaz-limit-")),
			...(rateLimit === undefined ? {} : { rateLimit }),
		});
	}
	const post = (
		resource: string,
		body: unknown,
		ip: string,
	): [Request, string[]] => [
		new Request(`${origin}/commerce/v1/${resource}`, {
			method: "POST",
			headers: {
				Origin: origin,
				"Content-Type": "application/json",
				"cf-connecting-ip": ip,
			},
			body: JSON.stringify(body),
		}),
		[resource],
	];
	it("answers 429 RATE_LIMITED after 30 shipping-option requests a minute from one client", async () => {
		const handle = await handler(true);
		// The clock stands still: requests come back slowly, and on a slow machine that gave the next one a turn.
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => void vi.useRealTimers());
		for (let i = 0; i < 30; i++)
			expect(
				(
					await handle(
						...post("shipping-options", { lines, recipient }, "203.0.113.1"),
					)
				).status,
			).toBe(200);
		const refused = await handle(
			...post("shipping-options", { lines, recipient }, "203.0.113.1"),
		);
		expect(refused.status).toBe(429);
		expect((await refused.json()).error.code).toBe("RATE_LIMITED");
		// Another shopper is unaffected.
		expect(
			(
				await handle(
					...post("shipping-options", { lines, recipient }, "203.0.113.2"),
				)
			).status,
		).toBe(200);
	});
	it("allows 60 quotes a minute (the form re-quotes after typing pauses)", async () => {
		const handle = await handler(true);
		// The clock stands still: requests come back slowly, and on a slow machine that gave the next one a turn.
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => void vi.useRealTimers());
		for (let i = 0; i < 60; i++)
			expect(
				(await handle(...post("quotes", { lines, recipient }, "203.0.113.3")))
					.status,
			).toBe(200);
		expect(
			(await handle(...post("quotes", { lines, recipient }, "203.0.113.3")))
				.status,
		).toBe(429);
	});
	it("stops quotes that keep guessing codes, without blocking quotes with no code", async () => {
		vi.stubEnv("PROMO_VOUCHER_ENABLED", "1");
		const handle = await handler(true);
		for (let i = 0; i < 5; i++) {
			const r = await handle(
				...post(
					"quotes",
					{ lines, recipient, couponCode: `KHONGCO${i}` },
					"203.0.113.4",
				),
			);
			expect((await r.json()).data.promotion.couponError).toBe("NOT_FOUND");
		}
		expect(
			(
				await handle(
					...post(
						"quotes",
						{ lines, recipient, couponCode: "ELIMAZTHU10" },
						"203.0.113.4",
					),
				)
			).status,
		).toBe(429);
		expect(
			(await handle(...post("quotes", { lines, recipient }, "203.0.113.4")))
				.status,
		).toBe(200);
		expect(rateLimits().couponFailures.blocked("203.0.113.5")).toBe(false);
	});
	it("is off in fixture mode unless asked for (no Nhanh calls to protect; e2e shares one client)", async () => {
		const handle = await handler();
		for (let i = 0; i < 35; i++)
			expect(
				(
					await handle(
						...post("shipping-options", { lines, recipient }, "203.0.113.6"),
					)
				).status,
			).toBe(200);
	});
});
