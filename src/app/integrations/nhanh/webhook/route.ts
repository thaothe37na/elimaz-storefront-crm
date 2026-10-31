import { webhookAuthFailed } from "../../../../server/nhanh/alerts";
import {
	type NhanhSettings,
	readNhanhSettings,
} from "../../../../server/nhanh/config";
import { createNhanhSource } from "../../../../server/nhanh/source";
import { createNhanhStore } from "../../../../server/nhanh/store";
import { WEBHOOK_SETTLE_MS } from "../../../../server/nhanh/sync";
import { receiveWebhook } from "../../../../server/nhanh/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
	"Cache-Control": "no-store",
	"X-Robots-Tag": "noindex, nofollow",
};

// Answer Nhanh at once; once a burst has settled, open the source, whose background refresh reads the named
// products and orders back from Nhanh. Each event pushes the run back (one run per burst); during a long stream a
// run still happens every ~10 seconds, followed by one more after the stream ends.
let timer: ReturnType<typeof setTimeout> | null = null;
let firstAt = 0;
let again = false;
function processSoon(settings: NhanhSettings) {
	const t = Date.now();
	if (timer && t - firstAt >= 10_000) {
		again = true;
		return;
	}
	if (timer) clearTimeout(timer);
	else firstAt = t;
	timer = setTimeout(() => {
		timer = null;
		try {
			createNhanhSource(settings);
		} catch {
			/* not connected or not synced yet: the next page request or sync picks the events up */
		}
		if (again) {
			again = false;
			processSoon(settings);
		}
	}, WEBHOOK_SETTLE_MS + 500);
	timer.unref?.();
}

export async function POST(request: Request) {
	const s = readNhanhSettings();
	const result = await receiveWebhook(request, {
		token: s.ok ? s.settings.webhookToken : null,
		businessId: s.ok ? s.settings.businessId : null,
		dataDir: s.ok ? s.settings.dataDir : ".fixture-data",
	}).catch(
		(): Awaited<ReturnType<typeof receiveWebhook>> => ({
			status: 500,
		}),
	);
	if (s.ok && result.status === 401)
		try {
			webhookAuthFailed(createNhanhStore(s.settings.dataDir));
		} catch {
			/* the alert never changes the answer */
		}
	if (
		s.ok &&
		result.status === 200 &&
		result.duplicate === false &&
		!result.ignored &&
		result.event !== "webhooksEnabled"
	)
		processSoon(s.settings);
	return new Response(null, { status: result.status, headers });
}
