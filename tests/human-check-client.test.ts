import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A minimal browser for the client side of the check: one fake Turnstile that answers each widget with a token,
// or asks for a click when `interactive` is set.
type Opts = Record<string, (t?: string) => void>;
let issued = 0;
let interactive = false;
let shown = 0;
function fakeBrowser(siteKey = "0x4site") {
	const el = () => {
		const node: Record<string, unknown> = {
			hidden: false,
			className: "",
			innerHTML: "",
			setAttribute() {},
			remove() {},
			appendChild(child: { onload?: () => void }) {
				if (child.onload) queueMicrotask(child.onload);
			},
			addEventListener() {},
			querySelector: () => node,
		};
		Object.defineProperty(node, "hidden", {
			get: () => true,
			set: (v: boolean) => {
				if (!v) shown++;
			},
		});
		return node;
	};
	const head = el();
	const body = el();
	vi.stubGlobal("document", {
		documentElement: { dataset: { turnstile: siteKey } },
		head,
		body,
		createElement: el,
		querySelector: () => null,
	});
	vi.stubGlobal("window", {
		turnstile: {
			render(_e: unknown, o: Opts) {
				if (interactive) queueMicrotask(() => o["before-interactive-callback"]());
				else queueMicrotask(() => o.callback(`tok-${++issued}`));
				return `w${issued}`;
			},
			remove() {},
		},
	});
}

const flush = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe("checkout prepares the 'Tôi là con người' token ahead (owner 05/11: đặt hàng chờ lâu)", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
		issued = 0;
		interactive = false;
		shown = 0;
		fakeBrowser();
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("hands the prepared token to the next request once, then fetches a fresh one", async () => {
		const m = await import("../src/features/security/human-check");
		m.prepareHumanCheck();
		await flush();
		expect(issued).toBe(1);
		expect(await m.humanHeaders()).toEqual({ "x-captcha-response": "tok-1" });
		// Single use: the next request (a retry) gets its own token.
		expect(await m.humanHeaders()).toEqual({ "x-captcha-response": "tok-2" });
	});

	it("never reuses a token older than four minutes (Turnstile keeps them five)", async () => {
		const m = await import("../src/features/security/human-check");
		m.prepareHumanCheck();
		await flush();
		vi.setSystemTime(Date.now() + 241_000);
		const h = await m.humanHeaders();
		expect(h["x-captcha-response"]).not.toBe("tok-1");
	});

	it("does not pop the card while the shopper is typing; the click on 'Đặt hàng' shows it instead", async () => {
		interactive = true;
		const m = await import("../src/features/security/human-check");
		m.prepareHumanCheck();
		await flush();
		expect(shown).toBe(0);
		// The real request falls back to the visible check.
		void m.humanHeaders();
		await flush();
		expect(shown).toBe(1);
	});

	it("adds nothing when the check is off (no site key)", async () => {
		fakeBrowser("");
		const m = await import("../src/features/security/human-check");
		m.prepareHumanCheck();
		expect(await m.humanHeaders()).toEqual({});
		expect(issued).toBe(0);
	});
});
