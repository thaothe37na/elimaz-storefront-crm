import { createHash, randomBytes, randomUUID } from "node:crypto";
import { catalogFiltersFromSearch } from "../../features/catalog/filters";
import { reasons } from "../../features/support/client";
import {
	BirthdayError,
	birthdayView,
	declineBirthday,
	saveBirthday,
} from "../birthday/service";
import { notifyStaff } from "../notify/telegram";
import { PayloadTooLarge, readCapped } from "../security/body";
import { buildReferralRef } from "../affiliate/referral";
import { clientIp, clientKey, trustedClientIp } from "../security/client-ip";
import { verifyHuman } from "../security/human-check";
import { rateLimits } from "../security/rate-limit";
import { createSupport } from "../support/service";
import { CommerceError, type Config, createCommerce } from "./service";

async function readBytes(request: Request, maximum = 16384) {
	try {
		const bytes = await readCapped(request, maximum);
		if (!bytes) throw new CommerceError("INVALID_INPUT");
		return bytes;
	} catch (e) {
		if (e instanceof PayloadTooLarge)
			throw new CommerceError("PAYLOAD_TOO_LARGE", 413);
		throw e;
	}
}
async function readJson(request: Request) {
	if (!request.headers.get("content-type")?.startsWith("application/json"))
		throw new CommerceError("INVALID_INPUT", 415);

	const bytes = await readBytes(request);
	try {
		return JSON.parse(bytes.toString("utf8")) as unknown;
	} catch {
		throw new CommerceError("INVALID_INPUT");
	}
}
/**
 * Flash sale paths (Task 217, M5-34), per browser session:
 *   POST flash/buy        {saleId, itemId, phone} → one try at a slot (the browser resends a busy one itself)
 *   GET  flash/holds/{ref} the hold page of this session's own slot
 *   POST flash/shipping   {ref, recipient} → shipping options for that one piece
 *   POST flash/complete   {ref, recipient, shippingOptionRef, note?} → the order (needs "Tôi là con người")
 * The shopper's IP goes to the CRM only as Cloudflare saw it (cf-connecting-ip, Task 203 limits per IP).
 */
async function flash(
	api: ReturnType<typeof createCommerce>,
	request: Request,
	path: string[],
	owner: string,
	config: Config,
	customerId?: string,
) {
	const limits = rateLimits(config.rateLimit ?? config.mode === "crm");
	const client = clientKey(request.headers);
	if (request.method === "GET" && path.length === 3 && path[1] === "holds")
		return api.flashHold(owner, path[2]);
	if (request.method !== "POST" || path.length !== 2)
		throw new CommerceError("METHOD_NOT_ALLOWED", 405);
	if (path[1] === "buy") {
		if (!limits.flashBuys.take(client))
			return { result: "too_fast", retryAfterMs: 3000 };
		const ip =
			trustedClientIp(request.headers) ??
			(config.deployment === "live" ? undefined : localIp(request.headers));
		// Without Cloudflare's address every shopper counts as one client at the CRM (fails towards "too fast").
		return api.flashBuy(owner, await readJson(request), {
			clientIp: ip ?? "127.0.0.1",
		});
	}
	if (path[1] === "shipping") {
		if (!limits.shippingOptions.take(client))
			throw new CommerceError("RATE_LIMITED", 429);
		return api.flashShipping(owner, await readJson(request));
	}
	if (path[1] === "complete") {
		if (!(await verifyHuman(request)))
			throw new CommerceError("HUMAN_CHECK_FAILED", 403);
		return api.flashComplete(owner, await readJson(request), customerId);
	}
	throw new CommerceError("NOT_FOUND", 404);
}
/** Local runs only (no Cloudflare): the address from x-forwarded-for when it is a plain IP. */
function localIp(headers: Headers) {
	const ip = clientIp(headers);
	return ip === "unknown" ? undefined : ip;
}
export function createHandler(
	config: Config,
	auth?: { customerId: (request: Request) => Promise<string | undefined> },
) {
	return async function handle(
		request: Request,
		path: string[],
	): Promise<Response> {
		const requestId = randomUUID();
		let newCookie: string | undefined;
		const respond = (body: unknown, status = 200) => {
			const headers = new Headers({
				"Content-Type": "application/json; charset=utf-8",
				"Cache-Control": "private, no-store",
				"X-Robots-Tag": "noindex, nofollow",
				"X-Content-Type-Options": "nosniff",
				"Referrer-Policy": "no-referrer",
				"X-Request-Id": requestId,
			});
			if (newCookie) headers.set("Set-Cookie", newCookie);
			if (status === 405) headers.set("Allow", "GET, POST");
			if (status === 200 && cacheFor)
				headers.set("Cache-Control", `private, max-age=${cacheFor}`);
			return new Response(JSON.stringify(body), { status, headers });
		};
		/** Seconds the shopper's own browser may keep a successful answer (public lists only; never shared caches). */
		let cacheFor = 0;
		try {
			const api = createCommerce(config);
			// flash/state (Task 217) is the same for every shopper: no session cookie, and Cloudflare may keep it 2 s
			// (layer 1 of the flash-sale defences). Everything else under flash/ is per session below.
			if (
				path.length === 2 &&
				path[0] === "flash" &&
				path[1] === "state" &&
				request.method === "GET"
			) {
				const data = await api.flashState();
				const response = respond({ data, meta: { requestId } });
				response.headers.set("Cache-Control", "public, max-age=0, s-maxage=2");
				return response;
			}
			void api.recoverStuck().catch(() => {});
			const token = request.headers
				.get("cookie")
				?.split(";")
				.map((s) => s.trim())
				.find((s) => s.startsWith("elimaz_fixture_session="))
				?.split("=")[1];
			const session =
				token && /^[a-f0-9]{64}$/.test(token)
					? token
					: randomBytes(32).toString("hex");
			if (session !== token)
				newCookie = `elimaz_fixture_session=${session}; HttpOnly; SameSite=Strict; Path=/commerce/v1; Max-Age=15552000${new URL(config.origin).protocol === "https:" ? "; Secure" : ""}`;
			const owner = createHash("sha256").update(session).digest("hex");
			const customerId =
				["orders", "checkouts", "service-requests", "attachments"].includes(
					path[0],
				) ||
				(path[0] === "flash" && path[1] === "complete")
					? await auth?.customerId(request)
					: undefined;
			if (!["GET", "POST", "DELETE"].includes(request.method))
				throw new CommerceError("METHOD_NOT_ALLOWED", 405);
			if (
				request.method === "DELETE" &&
				!(
					path.length === 4 &&
					path[0] === "orders" &&
					path[2] === "attachments"
				)
			)
				throw new CommerceError("METHOD_NOT_ALLOWED", 405);
			if (
				request.method !== "GET" &&
				request.headers.get("origin") !== config.origin
			)
				throw new CommerceError("ORIGIN_NOT_ALLOWED", 403);
			let data: unknown;
			const resource = path[0];
			// Requests that create something or try a phone number need the "Tôi là con người" check.
			if (
				request.method === "POST" &&
				((path.length === 1 &&
					["checkouts", "order-lookups", "service-requests"].includes(
						resource,
					)) ||
					(resource === "orders" &&
						path.length === 3 &&
						path[2] === "service-requests")) &&
				!(await verifyHuman(request))
			)
				throw new CommerceError("HUMAN_CHECK_FAILED", 403);
			const url = new URL(request.url);
			if (resource === "flash") {
				data = await flash(api, request, path, owner, config, customerId);
				return respond({ data, meta: { requestId } });
			}
			// Birthday gift card on the order result page (server/birthday): same access as the order itself.
			if (
				resource === "orders" &&
				path.length === 3 &&
				path[2] === "birthday"
			) {
				const { order } = await api.authorizedOrder(owner, path[1], customerId);
				const recipient = order.recipient;
				try {
					if (request.method === "GET")
						data = await birthdayView(recipient, config.dataDir);
					else if (request.method === "POST") {
						const body = await readJson(request);
						const decline =
							body &&
							typeof body === "object" &&
							(body as { decline?: unknown }).decline === true &&
							Object.keys(body).length === 1;
						data = decline
							? await declineBirthday(
									recipient,
									order.publicRef,
									config.dataDir,
								)
							: await saveBirthday(
									recipient,
									order.publicRef,
									body,
									config.dataDir,
								);
					} else throw new CommerceError("METHOD_NOT_ALLOWED", 405);
				} catch (e) {
					if (e instanceof BirthdayError)
						throw new CommerceError(e.code, e.status);
					throw e;
				}
				return respond({
					data,
					meta: {
						source: config.mode,
						environment: config.deployment,
						requestId,
					},
				});
			}
			const supportRoute =
				(resource === "orders" &&
					path.length >= 3 &&
					["service-requests", "attachments", "exchange-eligibility"].includes(
						path[2],
					)) ||
				["service-requests", "attachments"].includes(resource);
			if (supportRoute) {
				const crmClient = api.crmClient();
				const support = createSupport({
					dataDir: config.dataDir,
					authorizeOrder: (ref) => api.authorizedOrder(owner, ref, customerId),
					...(crmClient ? { crm: { client: crmClient } } : {}),
				});
				if (
					resource === "orders" &&
					path[2] === "exchange-eligibility" &&
					path.length === 3
				) {
					if (request.method !== "GET")
						throw new CommerceError("METHOD_NOT_ALLOWED", 405);
					data = await support.exchangeEligibility(path[1]);
				} else if (
					resource === "service-requests" &&
					path.length === 3 &&
					path[2] === "reply"
				) {
					if (request.method !== "POST")
						throw new CommerceError("METHOD_NOT_ALLOWED", 405);
					data = await support.reply(path[1], await readJson(request));
				} else if (
					resource === "service-requests" &&
					path.length === 3 &&
					path[2] === "cancel"
				) {
					if (request.method !== "POST")
						throw new CommerceError("METHOD_NOT_ALLOWED", 405);
					const body = await readJson(request);
					// Withdraw a customer's own request; no fields are accepted.
					if (!body || typeof body !== "object" || Object.keys(body).length)
						throw new CommerceError("INVALID_INPUT");
					data = await support.cancel(path[1]);
				} else if (
					resource === "orders" &&
					path[2] === "service-requests" &&
					path.length === 3
				) {
					if (request.method === "GET") data = await support.list(path[1]);
					else if (request.method === "POST") {
						const created = await support.create(
							path[1],
							await readJson(request),
						);
						data = created;
						const kind = {
							CANCEL: "hủy đơn",
							EXCHANGE: "đổi hàng",
							QUESTION: "hỗ trợ",
						}[created.type];
						void notifyStaff(
							[
								`📮 Yêu cầu ${kind} ${created.ref}`,
								`Đơn: ${created.orderRef}`,
								`Lý do: ${reasons[created.reason] ?? created.reason}`,
								...(created.items.length
									? [`Số dòng sản phẩm: ${created.items.length}`]
									: []),
								...(created.message ? [`Nội dung: ${created.message}`] : []),
								// CRM orders: staff answer in the CRM (Yêu cầu về đơn hàng), not the website admin.
								created.ref.startsWith("HUY-")
									? "CRM đã hủy đơn ngay (chưa gửi hãng)."
									: crmClient && !created.ref.startsWith("REQ-")
										? "Xử lý trong CRM: Yêu cầu về đơn hàng"
										: `Xử lý tại ${config.origin}/quan-tri`,
							].join("\n"),
						);
					} else throw new CommerceError("METHOD_NOT_ALLOWED", 405);
				} else if (
					resource === "orders" &&
					path[2] === "attachments" &&
					path.length === 3 &&
					request.method === "GET"
				) {
					data = await support.uploads(path[1]);
				} else if (
					resource === "orders" &&
					path[2] === "attachments" &&
					request.method === "POST" &&
					path.length === 3
				) {
					data = await support.upload(
						path[1],
						request.headers.get("content-type") ?? "",
						await readBytes(request, 5 * 1024 * 1024),
					);
				} else if (
					resource === "orders" &&
					path[2] === "attachments" &&
					request.method === "DELETE" &&
					path.length === 4
				) {
					data = await support.removeUpload(path[1], path[3]);
				} else if (
					resource === "service-requests" &&
					path.length === 2 &&
					request.method === "GET"
				) {
					data = await support.get(path[1]);
				} else if (
					resource === "service-requests" &&
					path.length === 2 &&
					path[1] === "recover" &&
					request.method === "POST"
				) {
					const body = (await readJson(request)) as {
						orderRef?: unknown;
						idempotencyKey?: unknown;
					};
					if (
						!body ||
						typeof body.orderRef !== "string" ||
						typeof body.idempotencyKey !== "string" ||
						Object.keys(body).some(
							(k) => !["orderRef", "idempotencyKey"].includes(k),
						)
					)
						throw new CommerceError("INVALID_INPUT");
					data = await support.recover(body.orderRef, body.idempotencyKey);
				} else if (
					resource === "attachments" &&
					path.length === 2 &&
					request.method === "GET"
				) {
					const image = await support.file(path[1]);
					return new Response(new Uint8Array(image.bytes), {
						headers: {
							"Content-Type": image.mime,
							"Cache-Control": "private, no-store",
							"X-Content-Type-Options": "nosniff",
							"Referrer-Policy": "no-referrer",
							"Cross-Origin-Resource-Policy": "same-origin",
							"Content-Disposition": "inline; filename=attachment.webp",
							"X-Robots-Tag": "noindex, nofollow",
						},
					});
				} else throw new CommerceError("METHOD_NOT_ALLOWED", 405);
			} else if (request.method === "GET") {
				if (path.length === 1 && resource === "catalog") {
					try {
						data = api.catalog(catalogFiltersFromSearch(url.searchParams));
					} catch (e) {
						if (e instanceof CommerceError) throw e;
						throw new CommerceError("INVALID_INPUT");
					}
				} else if (path.length === 1 && resource === "cart-products") {
					const value = url.searchParams.get("variantIds");
					if (
						!value ||
						value.length > 4000 ||
						url.searchParams.getAll("variantIds").length !== 1 ||
						[...url.searchParams.keys()].some((k) => k !== "variantIds")
					)
						throw new CommerceError("INVALID_INPUT");
					let ids: unknown;
					try {
						ids = JSON.parse(value);
					} catch {
						throw new CommerceError("INVALID_INPUT");
					}
					data = api.cartProducts(ids);
				} else if (path.length === 1 && resource === "categories")
					data = api.categories();
				else if (path.length === 1 && resource === "delivery-estimate") {
					const city = url.searchParams.has("cityId")
						? Number(url.searchParams.get("cityId"))
						: undefined;
					if (city !== undefined && (!Number.isSafeInteger(city) || city <= 0))
						throw new CommerceError("INVALID_INPUT");
					data = api.deliveryEstimate(city);
				} else if (path.length === 1 && resource === "addresses") {
					const parent = url.searchParams.has("parentId")
						? Number(url.searchParams.get("parentId"))
						: undefined;
					if (
						parent !== undefined &&
						(!Number.isSafeInteger(parent) || parent <= 0)
					)
						throw new CommerceError("INVALID_INPUT");
					data = await api.addresses(parent);
					// Provinces and wards hardly ever change (owner 05/11: "đặt hàng chờ hơi lâu"): the browser keeps
					// them a day, so the next checkout opens the lists at once.
					cacheFor = 86_400;
				} else if (
					path.length === 3 &&
					resource === "orders" &&
					path[2] === "payment"
				) {
					if (
						!rateLimits(
							config.rateLimit ?? config.mode === "crm",
						).payments.take(clientKey(request.headers))
					)
						throw new CommerceError("RATE_LIMITED", 429);
					data = await api.orderPayment(owner, path[1], customerId);
				} else if (path.length === 2 && resource === "products")
					data = api.product(path[1]);
				else if (path.length === 2 && resource === "inventory")
					data = api.inventory(path[1]);
				else if (path.length === 2 && resource === "checkouts")
					data = await api.intent(owner, path[1], customerId);
				else if (path.length === 2 && resource === "orders")
					data = await api.order(owner, path[1], customerId);
				else throw new CommerceError("NOT_FOUND", 404);
			} else {
				if (path.length === 1 && resource === "order-lookups") {
					data = api.lookupOrder(owner, await readJson(request));
					return respond({
						data,
						meta: {
							source: config.mode,
							environment: config.deployment,
							requestId,
						},
					});
				}
				if (
					path.length !== 1 ||
					![
						"quotes",
						"checkouts",
						"shipping-options",
						"payment-links",
					].includes(resource)
				)
					throw new CommerceError("METHOD_NOT_ALLOWED", 405);
				// Shipping options and quotes are open to every visitor (no "Tôi là con người" check) and can cost CRM
				// calls (shipping fee, coupon lookups, webQuote): limited per client in crm mode. Checkouts already need
				// the human check.
				const limits = rateLimits(config.rateLimit ?? config.mode === "crm"),
					client = clientKey(request.headers);
				if (
					(resource === "shipping-options" &&
						!limits.shippingOptions.take(client)) ||
					(resource === "quotes" && !limits.quotes.take(client))
				)
					throw new CommerceError("RATE_LIMITED", 429);
				if (resource === "payment-links" && !limits.payments.take(client))
					throw new CommerceError("RATE_LIMITED", 429);
				const body = await readJson(request);
				// The token comes in the body, never in the address: addresses are written to the access log.
				if (resource === "payment-links") {
					data = await api.paymentLink(
						(body as { token?: unknown } | null)?.token,
					);
					return respond({ data, meta: { requestId } });
				}
				const couponCode = (body as { couponCode?: unknown } | null)
					?.couponCode;
				// A client that keeps trying codes that do not exist is stopped here as on the voucher preview.
				if (
					resource === "quotes" &&
					typeof couponCode === "string" &&
					couponCode.trim() &&
					limits.couponFailures.blocked(client)
				)
					throw new CommerceError("RATE_LIMITED", 429);
				// The CRM counts wrong coupon codes per shopper IP (Task 482): only the address Cloudflare saw, never a
				// header the browser could choose.
				const ip = trustedClientIp(request.headers);
				const referralRef =
					resource === "checkouts"
						? buildReferralRef({
								cookieHeader: request.headers.get("cookie"),
								typedCode: (body as { referralCode?: unknown } | null)
									?.referralCode,
								accountId: customerId,
							})
						: undefined;
				const ctx = {
					...(ip ? { clientIp: ip } : {}),
					...(referralRef ? { referralRef } : {}),
				};
				data =
					resource === "shipping-options"
						? await api.shippingOptions(owner, body)
						: resource === "quotes"
							? await api.quote(owner, body, ctx)
							: await api.checkout(owner, body, customerId, ctx);
				if (
					resource === "quotes" &&
					(data as Awaited<ReturnType<typeof api.quote>>).promotion
						?.couponError === "NOT_FOUND"
				)
					limits.couponFailures.take(client);
			}
			return respond({
				data,
				meta: {
					source: config.mode,
					environment: config.deployment,
					requestId,
					...(config.mode === "fixture"
						? { notice: "Dữ liệu thử — không tạo đơn thật." }
						: {}),
				},
			});
		} catch (error) {
			const safe =
				error instanceof CommerceError
					? error
					: new CommerceError("INTERNAL_ERROR", 500);
			// Unexpected errors stay generic for the browser but must be traceable by requestId on the server.
			if (safe.status >= 500 && !(error instanceof CommerceError))
				console.error(`[commerce] ${requestId}`, error);
			return respond({ error: { code: safe.code, requestId } }, safe.status);
		}
	};
}
