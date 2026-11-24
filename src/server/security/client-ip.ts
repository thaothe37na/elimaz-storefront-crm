import { isIP } from "node:net";

/**
 * The shopper's IP for limits and logs. The origin only accepts connections from Cloudflare, and Cloudflare always
 * sets cf-connecting-ip to the address it saw (a visitor cannot choose it), so that header wins. x-forwarded-for is
 * only a fallback for local runs without Cloudflare: its first value is whatever the client sent, so it is never
 * read while cf-connecting-ip is present. Anything that is not a plain IP is ignored; no header → "unknown", one
 * shared bucket.
 */
export function clientIp(headers: Headers): string {
	const cf = headers.get("cf-connecting-ip")?.trim();
	if (cf && isIP(cf)) return cf;
	const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
	if (forwarded && isIP(forwarded)) return forwarded;
	return "unknown";
}

/**
 * The shopper's IP only when Cloudflare vouches for it (cf-connecting-ip), for services that trust it as the client's
 * address (the CRM's wrong-coupon limit, Task 482). No fallback to x-forwarded-for: without Cloudflare in front,
 * nothing is sent and the CRM counts under the website's key.
 */
export function trustedClientIp(headers: Headers): string | undefined {
	const cf = headers.get("cf-connecting-ip")?.trim();
	return cf && isIP(cf) ? cf : undefined;
}

/**
 * Rate-limit key for a client. IPv4 is the address itself. One IPv6 subscriber usually holds a whole /64 and can
 * rotate through it freely, so IPv6 is limited per /64 (the first four groups), never per address.
 */
export function clientKey(headers: Headers): string {
	const ip = clientIp(headers);
	if (isIP(ip) !== 6) return ip;
	return ipv6Prefix64(ip);
}

function ipv6Prefix64(ip: string) {
	const address = ip.toLowerCase().split("%")[0];
	// An IPv4-mapped address (::ffff:203.0.113.7) is that IPv4 client.
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
	if (mapped) return mapped[1];
	const [head, tail = ""] = address.split("::");
	const left = head ? head.split(":") : [];
	const right = address.includes("::") && tail ? tail.split(":") : [];
	const missing = 8 - left.length - right.length;
	const groups = [
		...left,
		...Array.from({ length: Math.max(0, missing) }, () => "0"),
		...right,
	];
	return (
		groups
			.slice(0, 4)
			.map((g) => g.replace(/^0+(?=.)/, ""))
			.join(":") + "::/64"
	);
}
