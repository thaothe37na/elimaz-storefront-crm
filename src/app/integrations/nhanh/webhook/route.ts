import { readNhanhSettings } from "../../../../server/nhanh/config";
import { receiveWebhook } from "../../../../server/nhanh/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
	"Cache-Control": "no-store",
	"X-Robots-Tag": "noindex, nofollow",
};
export async function POST(request: Request) {
	const s = readNhanhSettings();
	const result = await receiveWebhook(request, {
		token: s.ok ? s.settings.webhookToken : null,
		businessId: s.ok ? s.settings.businessId : null,
		dataDir: s.ok ? s.settings.dataDir : ".fixture-data",
	}).catch(() => ({ status: 500 }));
	return new Response(null, { status: result.status, headers });
}
