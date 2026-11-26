import { ZodError, z } from "zod";
import { getVerifiedCustomer } from "../../../../server/auth/access";
import { stopBirthdayAny } from "../../../../server/birthday/service";
import { readCommerce } from "../../../../server/commerce/read";
import { crmFeedbackClient } from "../../../../server/crm/feedback";
import { commerceMode } from "../../../../server/crm/settings";
import {
	demoReviewSummary,
	demoReviewsEnabled,
} from "../../../../server/engagement/demo-reviews";
import {
	EngagementError,
	readEngagement,
} from "../../../../server/engagement/store";
import {
	FeedbackError,
	feedbackDataDir,
	readFeedback,
	startFeedbackResend,
} from "../../../../server/feedback/store";
import { promoFlags } from "../../../../server/promotions/source";
import { PayloadTooLarge, readCapped } from "../../../../server/security/body";
import {
	clientKey,
	trustedClientIp,
} from "../../../../server/security/client-ip";
import { verifyHuman } from "../../../../server/security/human-check";
import { rateLimits } from "../../../../server/security/rate-limit";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const origin = () => process.env.APP_ORIGIN ?? "http://127.0.0.1:4175";
const headers = {
	"Cache-Control": "private, no-store",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
};
const json = (body: unknown, status = 200) =>
	Response.json(body, { status, headers });
async function readBody(request: Request) {
	// Streamed with a byte cap (up to 4 bytes per character), then the same 8000-character limit as before.
	let bytes: Buffer | null;
	try {
		bytes = await readCapped(request, 32000);
	} catch (e) {
		if (e instanceof PayloadTooLarge)
			throw new EngagementError("PAYLOAD_TOO_LARGE", 413);
		throw e;
	}
	const text = bytes ? bytes.toString("utf8") : "";
	if (text.length > 8000) throw new EngagementError("PAYLOAD_TOO_LARGE", 413);
	try {
		return JSON.parse(text || "null");
	} catch {
		throw new EngagementError("INVALID_INPUT", 400);
	}
}
/** Purchase proof for a review: an order of this account containing the variant, delivered. */
async function purchaseProof(customerId: string, variantId: string) {
	const commerce = readCommerce();
	for (const { publicRef } of commerce.customerOrders(customerId)) {
		const order = await commerce
			.order("", publicRef, customerId)
			.catch(() => null);
		if (!order) continue;
		const line = order.lines.find((l) => l.variantId === variantId);
		if (!line) continue;
		const product = commerce
			.cartProducts([variantId])
			.items.flatMap((p) => p.variants)
			.find((v) => v.id === variantId);
		return {
			orderRef: publicRef,
			size: product?.size ?? "",
			color: product?.color ?? "",
			delivered: (order.status as string) === "Delivered",
		};
	}
	return null;
}
async function handle(request: Request, path: string[]) {
	const method = request.method;
	if (method !== "GET" && request.headers.get("origin") !== origin())
		throw new EngagementError("FORBIDDEN_ORIGIN", 403);
	const store = readEngagement();
	const [resource, id] = path;
	// Newsletter sign-ups and new reviews need the "Tôi là con người" check.
	if (
		method === "POST" &&
		!id &&
		(resource === "newsletter" || resource === "reviews") &&
		!(await verifyHuman(request))
	)
		throw new EngagementError("HUMAN_CHECK_FAILED", 403);
	if (resource === "newsletter") {
		if (method === "POST" && !id)
			return json({ data: store.subscribe(await readBody(request)) });
		if (method === "POST" && id === "unsubscribe") {
			const body = (await readBody(request)) as { token?: unknown };
			return json({ data: store.unsubscribe(String(body?.token ?? "")) });
		}
	}
	// "Góp ý cho ELIMAZ" (owner 05/11): anyone may send; the human check, a hidden honeypot field and at most 5 per
	// hour per client keep it clean. Stored for staff in the admin (crm mode: sent to the CRM); nothing goes to Nhanh.
	if (resource === "feedback" && method === "POST" && !id) {
		if (!(await verifyHuman(request)))
			throw new EngagementError("HUMAN_CHECK_FAILED", 403);
		const input = await readBody(request);
		const meta = {
			client: clientKey(request.headers),
			device: request.headers.get("user-agent") ?? undefined,
		};
		try {
			// Task 465: COMMERCE_SOURCE=crm → the CRM keeps feedback (queued here until it has it).
			if (commerceMode() === "crm") {
				const client = crmFeedbackClient();
				if (!client) throw new EngagementError("UNAVAILABLE", 503);
				startFeedbackResend(feedbackDataDir(), crmFeedbackClient);
				return json(
					{ data: await readFeedback().submitToCrm(input, meta, client) },
					201,
				);
			}
			return json({ data: readFeedback().submit(input, meta) }, 201);
		} catch (e) {
			if (e instanceof FeedbackError)
				throw new EngagementError(e.code, e.status);
			throw e;
		}
	}
	// "Hủy nhận quà sinh nhật" link in the gift email (server/birthday).
	if (resource === "birthday" && method === "POST" && id === "stop") {
		const body = (await readBody(request)) as { token?: unknown };
		return json({
			data: { stopped: await stopBirthdayAny(String(body?.token ?? "")) },
		});
	}
	if (resource === "promotions" && method === "GET" && !id) {
		// Public display data only; quote/checkout recompute everything server-side.
		const flags = promoFlags(),
			now = Date.now();
		const programs = [
			// Owner 04/11: a campaign made in the admin ("Flash sale 11.11") is an offer program too: it drives the
			// home offer strip and the offers page, soonest ending first.
			...readCommerce().campaignOffers(now),
			...(flags.flash
				? // Display only: an unavailable source shows no flash prices rather than failing the page.
					await (async () =>
						readCommerce().promotions().flashPrograms(now))().catch(() => [])
				: []),
		];
		return json({
			data: {
				flags: {
					voucher: flags.voucher,
					// "Offer programs on": Nhanh flash price lists or admin campaigns.
					flash: flags.flash || !!flags.campaigns,
					loyalty: flags.loyalty,
				},
				now: new Date(now).toISOString(),
				programs: programs.filter(
					(p) => Date.parse(p.endsAt) > now - 7 * 864e5,
				),
			},
		});
	}
	if (resource === "promotions" && method === "POST" && id === "preview") {
		const flags = promoFlags();
		if (!flags.voucher) throw new EngagementError("FEATURE_DISABLED", 409);
		// Each new code costs up to three Nhanh calls and anyone can call this: limited per client, and much more
		// strictly once the client has tried several codes that do not exist (guessing codes).
		// Live sources only (Nhanh, or the CRM's webQuote in crm mode); the fixture stays unlimited for tests.
		const limits = rateLimits(commerceMode() !== "fixture"),
			client = clientKey(request.headers);
		if (
			limits.couponFailures.blocked(client) ||
			!limits.couponPreview.take(client)
		)
			throw new EngagementError("RATE_LIMITED", 429);
		const body = z
			.strictObject({
				couponCode: z.string().trim().min(1).max(40),
				lines: z
					.array(
						z.strictObject({
							variantId: z.string().min(1).max(80),
							quantity: z.number().int().positive().max(20),
						}),
					)
					.min(1)
					.max(30),
				// The buyer's phone once typed (crm mode: birthday codes are tied to it).
				mobile: z
					.string()
					.regex(/^0\d{9}$/)
					.optional(),
			})
			.parse(await readBody(request));
		const preview = await readCommerce()
			.previewPromotion(body, { clientIp: trustedClientIp(request.headers) })
			.catch((e: unknown) => {
				// crm mode: the CRM's wrong-code limit (Task 482) is the shopper's "too many tries", not an outage.
				if ((e as { code?: string })?.code === "RATE_LIMITED")
					throw new EngagementError("RATE_LIMITED", 429);
				throw e;
			});
		if (preview.couponError === "NOT_FOUND") limits.couponFailures.take(client);
		return json({ data: preview });
	}
	if (resource === "reviews" && method === "GET" && id) {
		const summary = store.reviewSummary(id);
		// Demo copies only (DEMO_REVIEWS=1, never Nhanh/live): sample reviews where a product has none yet.
		if (!summary.count && demoReviewsEnabled()) {
			let variants: { color: string; size: string }[] = [];
			try {
				variants = (await readCommerce().product(id)).variants.map((v) => ({
					color: v.color,
					size: v.size,
				}));
			} catch {}
			return json({ data: demoReviewSummary(id, variants) });
		}
		return json({ data: summary });
	}
	const customer = await getVerifiedCustomer(request.headers);
	if (resource === "wishlist") {
		// Every page asks for the list once; a guest is a normal answer, not an error (no 401 in the console,
		// 06/11 audit): data null tells the browser to keep the list on this device. Saving still needs a sign-in.
		if (!customer && method === "GET" && !id) return json({ data: null });
		if (!customer) throw new EngagementError("UNAUTHENTICATED", 401);
		if (method === "GET" && !id)
			return json({ data: store.wishlist(customer.id) });
		if (method === "POST" && !id)
			return json({
				data: store.addWishlist(customer.id, await readBody(request)),
			});
		if (method === "DELETE" && id)
			return json({ data: store.removeWishlist(customer.id, id) });
	}
	if (resource === "reviews" && method === "POST" && !id) {
		if (!customer) throw new EngagementError("UNAUTHENTICATED", 401);
		const body = await readBody(request);
		const variantId = typeof body?.variantId === "string" ? body.variantId : "";
		const proof = await purchaseProof(customer.id, variantId);
		if (!proof) throw new EngagementError("NOT_ELIGIBLE", 409);
		return json(
			{
				data: store.createReview(
					{ id: customer.id, name: customer.name },
					body,
					proof,
				),
			},
			201,
		);
	}
	throw new EngagementError("NOT_FOUND", 404);
}
async function route(
	request: Request,
	{ params }: { params: Promise<{ path: string[] }> },
) {
	try {
		return await handle(request, (await params).path);
	} catch (error) {
		const e =
			error instanceof EngagementError
				? error
				: error instanceof ZodError || error instanceof SyntaxError
					? new EngagementError("INVALID_INPUT", 400)
					: new EngagementError("UNAVAILABLE", 503);
		return json({ error: { code: e.code } }, e.status);
	}
}

export { route as GET, route as POST, route as DELETE };
