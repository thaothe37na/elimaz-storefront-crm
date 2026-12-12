import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

/**
 * Designer banners uploaded in the admin (owner 29/10: "upload ảnh lên là trên web hiển thị"). Each upload is checked
 * to be a real JPEG/PNG/WebP picture, re-encoded to WebP without its metadata (no camera or location data leaves the
 * designer's file), and stored twice under the data volume: full width for laptops and a half-width copy for phones and
 * small screens. The id is a hash of the picture, so the same file uploaded twice is stored once and its URL never
 * changes content (served with a year-long cache).
 */
export const BANNER_UPLOAD_MAX = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const ID = /^[a-f0-9]{32}$/;
export const bannerImageId = (id: string) => ID.test(id);
const folder = (dataDir: string) => join(dataDir, "banner-images");
const file = (dataDir: string, id: string, small: boolean) =>
	join(folder(dataDir), `${id}${small ? "-s" : ""}.webp`);
/** Public address of a stored banner picture. */
export const bannerImageUrl = (id: string, small = false) =>
	`/anh-banner/${id}${small ? "-s" : ""}.webp`;

export class BannerImageError extends Error {
	constructor(
		readonly code: string,
		readonly status = 400,
	) {
		super(code);
	}
}
function format(bytes: Buffer) {
	if (
		bytes
			.subarray(0, 8)
			.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
	)
		return "png";
	if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
	if (
		bytes.toString("ascii", 0, 4) === "RIFF" &&
		bytes.toString("ascii", 8, 12) === "WEBP"
	)
		return "webp";
	return null;
}
export async function storeBannerImage(
	dataDir: string,
	mime: string,
	bytes: Buffer,
) {
	if (bytes.length > BANNER_UPLOAD_MAX)
		throw new BannerImageError("IMAGE_TOO_LARGE", 413);
	const kind = format(bytes);
	if (!kind || mime !== `image/${kind}`)
		throw new BannerImageError("INVALID_IMAGE");
	let full: Buffer, small: Buffer, width: number, height: number;
	try {
		const image = sharp(bytes, {
			limitInputPixels: MAX_PIXELS,
			failOn: "warning",
		});
		const meta = await image.metadata();
		if (meta.format !== kind || (meta.pages ?? 1) > 1 || !meta.width)
			throw new Error("INVALID_IMAGE");
		const encode = (w: number) =>
			sharp(bytes, { limitInputPixels: MAX_PIXELS })
				.rotate()
				.resize({ width: w, withoutEnlargement: true })
				.webp({ quality: 82 })
				.toBuffer({ resolveWithObject: true });
		const big = await encode(2400);
		full = big.data;
		width = big.info.width;
		height = big.info.height;
		small = (await encode(1200)).data;
	} catch {
		throw new BannerImageError("INVALID_IMAGE");
	}
	if (width < 600) throw new BannerImageError("IMAGE_TOO_SMALL");
	const id = createHash("sha256").update(full).digest("hex").slice(0, 32);
	await mkdir(folder(dataDir), { recursive: true, mode: 0o700 });
	for (const [data, isSmall] of [
		[full, false],
		[small, true],
	] as const)
		await writeFile(file(dataDir, id, isSmall), data, {
			flag: "wx",
			mode: 0o644,
		}).catch((e: NodeJS.ErrnoException) => {
			if (e.code !== "EEXIST") throw e;
		});
	return { id, width, height, bytes: full.length, url: bannerImageUrl(id) };
}
/** The stored picture, or null when the id is unknown (deleted from the volume, or never uploaded). */
export async function readBannerImage(
	dataDir: string,
	id: string,
	small: boolean,
) {
	if (!bannerImageId(id)) return null;
	try {
		return await readFile(file(dataDir, id, small));
	} catch {
		return null;
	}
}
/** For the banner resolver: a banner whose picture is gone hides itself instead of showing an empty frame. */
export const bannerImageExists = (dataDir: string, id: string) =>
	bannerImageId(id) && existsSync(file(dataDir, id, false));
