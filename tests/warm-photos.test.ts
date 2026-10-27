import { describe, expect, it } from "vitest";
import { photoWidths } from "../src/server/media/photo-sizes";
import { createPhotoWarmer } from "../src/server/media/warm-photos";

function fakeFetch(fail?: string) {
	const calls: { url: string; accept: string }[] = [];
	let active = 0;
	let maxActive = 0;
	const fetch = (async (input: string, init?: RequestInit) => {
		active++;
		maxActive = Math.max(maxActive, active);
		calls.push({
			url: input,
			accept: new Headers(init?.headers).get("accept") ?? "",
		});
		await new Promise((r) => setTimeout(r, 1));
		active--;
		if (fail && input.includes(encodeURIComponent(fail)))
			throw new Error("down");
		return new Response("img");
	}) as typeof globalThis.fetch;
	return { fetch, calls, maxActive: () => maxActive };
}
const a = "https://pos.nvncdn.com/x/a.png?v=1";
const b = "https://pos.nvncdn.com/x/b.png?v=2";

describe("photo warm-up (owner 28/10)", () => {
	it("asks the server for every width the pages use, one request at a time, as WebP", async () => {
		const f = fakeFetch();
		const warmer = createPhotoWarmer({
			origin: "http://127.0.0.1:4175",
			fetch: f.fetch,
		});
		await warmer.warm([a]);
		expect(f.calls.map((c) => c.url)).toEqual(
			photoWidths.map(
				(w) =>
					`http://127.0.0.1:4175/_next/image?url=${encodeURIComponent(a)}&w=${w}&q=75`,
			),
		);
		expect(photoWidths).toContain(128);
		expect(f.calls.every((c) => c.accept.startsWith("image/webp"))).toBe(true);
		expect(f.maxActive()).toBe(1);
	});

	it("only prepares photos it has not seen, even when called while busy", async () => {
		const f = fakeFetch();
		const warmer = createPhotoWarmer({
			origin: "http://h",
			fetch: f.fetch,
			widths: [96],
		});
		const first = warmer.warm([a, a]);
		const second = warmer.warm([a, b]);
		await Promise.all([first, second]);
		await warmer.warm([a, b]);
		expect(f.calls.map((c) => c.url)).toEqual([
			`http://h/_next/image?url=${encodeURIComponent(a)}&w=96&q=75`,
			`http://h/_next/image?url=${encodeURIComponent(b)}&w=96&q=75`,
		]);
	});

	it("keeps going past a photo that fails and does not retry it on every rebuild", async () => {
		const f = fakeFetch(a);
		const warmer = createPhotoWarmer({
			origin: "http://h",
			fetch: f.fetch,
			widths: [96, 128],
		});
		await warmer.warm([a, b]);
		await warmer.warm([a, b]);
		expect(f.calls).toHaveLength(4);
		expect(
			f.calls.slice(2).every((c) => c.url.includes(encodeURIComponent(b))),
		).toBe(true);
	});
});
