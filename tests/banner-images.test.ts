import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
	bannerImageExists,
	readBannerImage,
	storeBannerImage,
} from "../src/server/banners/images";

const picture = (width: number, height: number, format: "png" | "jpeg") =>
	sharp({
		create: { width, height, channels: 3, background: "#9d3f35" },
	})
		[format]()
		.withMetadata({ exif: { IFD0: { Copyright: "designer laptop" } } })
		.toBuffer();

describe("uploaded banner pictures", () => {
	it("re-encodes a real picture to WebP without metadata, in two widths, once per content", async () => {
		const dir = mkdtempSync(join(tmpdir(), "banner-img-"));
		const bytes = await picture(2368, 600, "jpeg");
		const stored = await storeBannerImage(dir, "image/jpeg", bytes);
		expect(stored.id).toMatch(/^[a-f0-9]{32}$/);
		expect([stored.width, stored.height]).toEqual([2368, 600]);
		expect(stored.url).toBe(`/anh-banner/${stored.id}.webp`);
		const full = await readBannerImage(dir, stored.id, false);
		const small = await readBannerImage(dir, stored.id, true);
		const meta = await sharp(full!).metadata();
		expect(meta.format).toBe("webp");
		expect(meta.exif).toBeUndefined();
		expect((await sharp(small!).metadata()).width).toBe(1200);
		expect(bannerImageExists(dir, stored.id)).toBe(true);
		// The same file again: same id, nothing duplicated.
		expect((await storeBannerImage(dir, "image/jpeg", bytes)).id).toBe(
			stored.id,
		);
	});
	it("refuses what is not a JPEG/PNG/WebP picture, a type that does not match, and tiny pictures", async () => {
		const dir = mkdtempSync(join(tmpdir(), "banner-img-"));
		const png = await picture(1080, 640, "png");
		await expect(storeBannerImage(dir, "image/jpeg", png)).rejects.toThrow(
			"INVALID_IMAGE",
		);
		await expect(
			storeBannerImage(
				dir,
				"image/png",
				Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
			),
		).rejects.toThrow("INVALID_IMAGE");
		await expect(
			storeBannerImage(dir, "image/png", await picture(300, 100, "png")),
		).rejects.toThrow("IMAGE_TOO_SMALL");
		expect(await readBannerImage(dir, "../../etc/passwd", false)).toBeNull();
		expect(await readBannerImage(dir, "a".repeat(32), false)).toBeNull();
	});
});
