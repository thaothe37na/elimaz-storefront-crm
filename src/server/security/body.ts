export class PayloadTooLarge extends Error {
	constructor() {
		super("PAYLOAD_TOO_LARGE");
	}
}
/**
 * Reads a request body up to `maximum` bytes, stopping the stream as soon as it goes over (request.text() would buffer
 * whatever a client sends first). null = the request has no body.
 */
export async function readCapped(request: Request, maximum: number) {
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
			throw new PayloadTooLarge();
		}
		parts.push(value);
	}
	return Buffer.concat(parts);
}
