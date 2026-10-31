// Small JSON bodies from the browser (error and CSP reports): read at most `maximum` bytes, never buffer more, and
// accept them only from the shop's own pages (Origin = APP_ORIGIN) so other sites cannot fill the staff chat.
export async function readSmallText(request: Request, maximum = 8192) {
	const reader = request.body?.getReader();
	if (!reader) return null;
	let length = 0;
	const parts: Uint8Array[] = [];
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.byteLength;
		if (length > maximum) {
			await reader.cancel();
			return null;
		}
		parts.push(value);
	}
	return Buffer.concat(parts).toString("utf8");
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
