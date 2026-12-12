import { PayloadTooLarge, readCapped } from "./body";

// Small JSON bodies from the browser (error and CSP reports): read at most `maximum` bytes, never buffer more, and
// accept them only from the shop's own pages (Origin = APP_ORIGIN) so other sites cannot fill the staff chat.
export async function readSmallText(request: Request, maximum = 8192) {
	try {
		return (await readCapped(request, maximum))?.toString("utf8") ?? null;
	} catch (e) {
		if (e instanceof PayloadTooLarge) return null;
		throw e;
	}
}

export function fromOwnSite(
	request: Request,
	appOrigin = process.env.APP_ORIGIN,
) {
	const origin = request.headers.get("origin");
	if (!appOrigin || !origin) return false;
	try {
		return new URL(origin).origin === new URL(appOrigin).origin;
	} catch {
		return false;
	}
}
