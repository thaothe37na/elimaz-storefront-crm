import { resolve } from "node:path";
import { readBannerImage } from "../../../server/banners/images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Banner pictures uploaded in the admin: "<id>.webp" full width, "<id>-s.webp" the small copy. Ids are content hashes. */
export async function GET(
	_request: Request,
	context: { params: Promise<{ file: string }> },
) {
	const { file } = await context.params;
	const m = /^([a-f0-9]{32})(-s)?\.webp$/.exec(file);
	const bytes = m
		? await readBannerImage(
				resolve(
					/*turbopackIgnore: true*/ process.env.FIXTURE_DATA_DIR ??
						".fixture-data",
				),
				m[1],
				!!m[2],
			)
		: null;
	if (!bytes)
		return new Response("Not found", {
			status: 404,
			headers: { "cache-control": "no-store" },
		});
	return new Response(new Uint8Array(bytes), {
		headers: {
			"content-type": "image/webp",
			"cache-control": "public, max-age=31536000, immutable",
			"x-content-type-options": "nosniff",
		},
	});
}
