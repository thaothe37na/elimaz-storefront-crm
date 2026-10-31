import { reportError } from "../../../server/notify/errors";
import {
	fromOwnSite,
	readSmallText,
} from "../../../server/security/small-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Errors the shopper's browser hit (error.tsx / global-error.tsx) → staff Telegram, throttled in notify/errors.
// Always 204: the page never waits on or reacts to this.
export async function POST(request: Request) {
	if (fromOwnSite(request)) {
		const text = await readSmallText(request, 4096).catch(() => null);
		try {
			const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
			if (body && typeof body === "object") {
				const str = (v: unknown, n: number) =>
					typeof v === "string" ? v.slice(0, n) : undefined;
				reportError({
					source: "client",
					kind: str(body.kind, 60) || "Error",
					path: str(body.path, 200),
					message: str(body.message, 300),
					digest: str(body.digest, 40),
				});
			}
		} catch {
			// Not JSON: ignore.
		}
	}
	return new Response(null, {
		status: 204,
		headers: { "Cache-Control": "no-store" },
	});
}
