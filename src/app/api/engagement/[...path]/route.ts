import { ZodError, z } from "zod";
import { getVerifiedCustomer } from "../../../../server/auth/access";
import { readCommerce } from "../../../../server/commerce/read";
import {
	EngagementError,
	readEngagement,
} from "../../../../server/engagement/store";
import { applyPromotions } from "../../../../server/promotions/engine";
import { promoFlags } from "../../../../server/promotions/source";
import { verifyHuman } from "../../../../server/security/human-check";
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
	const text = await request.text();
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
	if (resource === "promotions" && method === "GET" && !id) {
		// Public display data only; quote/checkout recompute everything server-side.
		const flags = promoFlags(),
			now = Date.now();
		const programs = flags.flash
			? // Display only: an unavailable source shows no flash prices rather than failing the page.
				await (async () =>
					readCommerce().promotions().flashPrograms(now))().catch(() => [])
			: [];
		return json({
			data: {
				flags: {
					voucher: flags.voucher,
					flash: flags.flash,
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
			})
			.parse(await readBody(request));
		const commerce = readCommerce(),
			now = Date.now(),
			source = commerce.promotions();
		const products = commerce.cartProducts(
			body.lines.map((l) => l.variantId),
		).items;
		const lines = body.lines.flatMap((l) => {
			const product = products.find((p) =>
				p.variants.some((v) => v.id === l.variantId),
			);
			const variant = product?.variants.find((v) => v.id === l.variantId);
			return variant
				? [
						{
							variantId: l.variantId,
							productCode: product?.code,
							unitPrice: variant.unitPrice,
							quantity: l.quantity,
						},
					]
				: [];
		});
		const coupon = await source.coupon(body.couponCode.trim().toUpperCase());
		const result = applyPromotions(
			{ lines, couponCode: body.couponCode },
			{
				now,
				flags,
				flash: await source.flashPrograms(now),
				findCoupon: () => coupon,
			},
		);
		return json({
			data: {
				coupon: result.coupon,
				couponError: result.couponError,
				merchandiseTotal: result.merchandiseTotal,
			},
		});
	}
	if (resource === "reviews" && method === "GET" && id)
		return json({ data: store.reviewSummary(id) });
	const customer = await getVerifiedCustomer(request.headers);
	if (resource === "wishlist") {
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
