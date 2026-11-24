// Fake CRM for storefront tests (Task 210, M5-27): a real HTTP server on 127.0.0.1 (random port) answering the
// /api/v1/web/* operations of contracts/crm-openapi.yaml. Every operation in the contract is routed by its
// operationId; a few have built-in behaviour (catalogue pages with ETag, one order per externalRef), the others
// answer 501 until a test (or a later task) registers a handler with `handle()`.
// Scripted scenarios per operation, consumed one per request: right answer, N × 503, answer lost after the write,
// CRM down, hang, quote_changed, out_of_stock, any reply. The idempotency store mirrors ADR-41: the same
// Idempotency-Key gets the stored answer back with Idempotent-Replayed: true.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import type { CrmSchemas } from "../../src/server/crm/client";

export type FakeReply = {
	status: number;
	body?: unknown;
	headers?: Record<string, string>;
};
export type FakeStep =
	/** The operation's normal behaviour. */
	| { kind: "ok" }
	| { kind: "reply"; reply: FakeReply }
	/** An Error body {error, request_id} with this status (Retry-After seconds when given). */
	| {
			kind: "error";
			status: number;
			error: string;
			retryAfter?: number;
			extra?: Record<string, unknown>;
	  }
	/** Never answer (the client must time out); `ms` answers normally after that long. */
	| { kind: "hang"; ms?: number }
	/** Do the write (and store it under the key) but cut the connection before the answer. */
	| { kind: "lose-answer" }
	/** Send 200 headers and the start of a body, then nothing (the client must time out while reading). */
	| { kind: "stall-body" }
	/** Reset the connection without doing anything. */
	| { kind: "drop" }
	| { kind: "quote_changed"; quote?: unknown }
	| { kind: "out_of_stock"; variantId: string; available?: number };

export type FakeRequest = {
	operation: string;
	method: string;
	path: string;
	params: Record<string, string>;
	query: Record<string, string>;
	headers: Record<string, string | undefined>;
	body: unknown;
};
export type FakeHandler = (
	req: FakeRequest,
	crm: FakeCrm,
) => FakeReply | Promise<FakeReply>;

export type FakeCrm = {
	url: string;
	serviceKey: string;
	/** Every request that reached a handler or a scripted step (not the ones refused while down). */
	requests: FakeRequest[];
	state: {
		products: CrmSchemas["WebProduct"][];
		changedProductIds: string[];
		taxonomy: CrmSchemas["WebTaxonomy"];
		sold: CrmSchemas["WebSoldItem"][];
		locations: CrmSchemas["WebLocations"];
		/** Variant ids with 1–3 sellable units (webAvailability `low`); `available` follows the product state. */
		lowStock: Set<string>;
		/** Orders by externalRef (one per externalRef, as the CRM does). */
		orders: Map<
			string,
			CrmSchemas["WebOrderCreated"] & { request: unknown; submittedVia: string }
		>;
	};
	/** Queue steps for an operation; each request consumes one. */
	script(operation: string, ...steps: FakeStep[]): void;
	handle(operation: string, handler: FakeHandler): void;
	/** CRM stopped: every connection is reset until up(). */
	down(): void;
	up(): void;
	close(): Promise<void>;
};

export const times = (n: number, step: FakeStep): FakeStep[] =>
	Array.from({ length: n }, () => step);

/** A valid-looking service key for tests (shape of identity.GenerateServiceKey). */
export const TEST_SERVICE_KEY = `ek_${"a".repeat(12)}_${"b2c3d4e5".repeat(6)}abcd`;

type Route = {
	method: string;
	pattern: RegExp;
	names: string[];
	operation: string;
	/** The operation declares the IdempotencyKey parameter (required by the CRM). */
	needsKey: boolean;
};

/** Routes from the committed contract: path line, then method line, then operationId. */
export function contractRoutes(
	file = join(__dirname, "../../contracts/crm-openapi.yaml"),
): Route[] {
	const routes: Route[] = [];
	let path = "";
	let method = "";
	let current: Route | undefined;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		const p = /^ {2}(\/api\/v1\/web\/[^:]+):\s*$/.exec(line);
		if (p) {
			path = p[1];
			current = undefined;
		}
		const m = /^ {4}(get|post|put|patch|delete):\s*$/.exec(line);
		if (m && path) {
			method = m[1].toUpperCase();
			current = undefined;
		}
		if (current && line.includes('"#/components/parameters/IdempotencyKey"'))
			current.needsKey = true;
		const o = /^ {6}operationId:\s*(\w+)/.exec(line);
		if (o && path && method) {
			const names: string[] = [];
			const source = path.replace(/\{(\w+)\}/g, (_, n: string) => {
				names.push(n);
				return "([^/]+)";
			});
			current = {
				method,
				pattern: new RegExp(`^${source}$`),
				names,
				operation: o[1],
				needsKey: false,
			};
			routes.push(current);
			method = "";
		}
		if (/^components:/.test(line)) break;
	}
	return routes;
}

const errorReply = (
	status: number,
	error: string,
	extra: Record<string, unknown> = {},
	retryAfter?: number,
): FakeReply => ({
	status,
	body: { error, request_id: randomUUID(), ...extra },
	headers:
		retryAfter === undefined ? {} : { "Retry-After": String(retryAfter) },
});

const etagOf = (body: unknown) =>
	`"${createHash("sha256").update(JSON.stringify(body)).digest("hex")}"`;

const withEtag = (req: FakeRequest, body: unknown): FakeReply => {
	const etag = etagOf(body);
	if (req.headers["if-none-match"] === etag)
		return { status: 304, headers: { ETag: etag } };
	return { status: 200, body, headers: { ETag: etag } };
};

const defaults: Record<string, FakeHandler> = {
	webCatalogProducts(req, crm) {
		const all = crm.state.products;
		let body: CrmSchemas["WebProductPage"];
		if (req.query.ids) {
			const ids = new Set(req.query.ids.split(","));
			body = { items: all.filter((p) => ids.has(p.id)) };
		} else {
			const start = Number(req.query.cursor ?? 0) || 0;
			const limit = Math.min(Number(req.query.limit ?? 200) || 200, 200);
			const items = all.slice(start, start + limit);
			body =
				start + limit < all.length
					? { items, nextCursor: String(start + limit) }
					: { items };
		}
		const etag = etagOf(body);
		if (req.headers["if-none-match"] === etag)
			return { status: 304, headers: { ETag: etag } };
		return { status: 200, body, headers: { ETag: etag } };
	},
	webCatalogTaxonomy(req, crm) {
		return withEtag(req, crm.state.taxonomy);
	},
	webLocations(req, crm) {
		return withEtag(req, crm.state.locations);
	},
	webSold30d(_req, crm) {
		const body: CrmSchemas["WebSold30"] = {
			items: crm.state.sold,
			asOf: new Date().toISOString(),
		};
		return { status: 200, body };
	},
	webAvailability(req, crm) {
		const ids = (req.query.variantIds ?? "").split(",").filter(Boolean);
		if (!ids.length || ids.length > 100)
			return errorReply(400, "invalid_variant_ids");
		const variants = new Map(
			crm.state.products.flatMap((p) => p.variants.map((v) => [v.id, v])),
		);
		const body: CrmSchemas["WebAvailability"] = {
			items: ids
				.filter((id) => variants.has(id))
				.sort()
				.map((id) => ({
					variantId: id,
					available: variants.get(id)!.available,
					low: crm.state.lowStock.has(id),
				})),
			ttlS: 5,
		};
		return { status: 200, body };
	},
	webCatalogChanges(_req, crm) {
		const body: CrmSchemas["WebCatalogChanges"] = {
			productIds: crm.state.changedProductIds,
			until: new Date().toISOString(),
			hasMore: false,
		};
		return { status: 200, body };
	},
	webCreateOrder(req, crm) {
		const order = req.body as CrmSchemas["WebOrderRequest"];
		const known = crm.state.orders.get(order.externalRef);
		if (known) {
			const { request: _r, submittedVia: _s, ...created } = known;
			return { status: 201, body: created };
		}
		const grandTotal = order.quoted?.grandTotal ?? 0;
		const created: CrmSchemas["WebOrderCreated"] = {
			orderId: randomUUID(),
			code: `W${String(crm.state.orders.size + 1).padStart(6, "0")}`,
			status: "new",
			grandTotal,
			priceReview: false,
		};
		crm.state.orders.set(order.externalRef, {
			...created,
			request: order,
			submittedVia: order.submittedVia,
		});
		return { status: 201, body: created };
	},
};

async function readBody(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	const text = Buffer.concat(chunks).toString("utf8");
	if (!text) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

export async function startFakeCrm(
	options: { serviceKey?: string } = {},
): Promise<FakeCrm> {
	const serviceKey = options.serviceKey ?? TEST_SERVICE_KEY;
	const routes = contractRoutes();
	const scripts = new Map<string, FakeStep[]>();
	const handlers = new Map<string, FakeHandler>(Object.entries(defaults));
	// `${operation} ${key}` -> stored answer and the body it answered (ADR-41: same key, other body → refused).
	const stored = new Map<string, { reply: FakeReply; body: string }>();
	const sockets = new Set<Socket>();
	const timers = new Set<NodeJS.Timeout>();
	let isDown = false;

	const crm: FakeCrm = {
		url: "",
		serviceKey,
		requests: [],
		state: {
			products: [],
			changedProductIds: [],
			taxonomy: { categories: [], attributes: [], tags: [] },
			sold: [],
			locations: { provinces: [] },
			lowStock: new Set(),
			orders: new Map(),
		},
		script(operation, ...steps) {
			scripts.set(operation, [...(scripts.get(operation) ?? []), ...steps]);
		},
		handle(operation, handler) {
			handlers.set(operation, handler);
		},
		down() {
			isDown = true;
			for (const s of sockets) s.destroy();
		},
		up() {
			isDown = false;
		},
		close: () =>
			new Promise<void>((resolve) => {
				for (const t of timers) clearTimeout(t);
				for (const s of sockets) s.destroy();
				server.close(() => resolve());
			}),
	};

	const send = (res: ServerResponse, reply: FakeReply, replayed = false) => {
		const headers: Record<string, string> = { ...reply.headers };
		if (replayed) headers["Idempotent-Replayed"] = "true";
		if (reply.body !== undefined && reply.status !== 304) {
			headers["Content-Type"] = "application/json";
			res.writeHead(reply.status, headers).end(JSON.stringify(reply.body));
		} else res.writeHead(reply.status, headers).end();
	};

	const storable = (r: FakeReply) =>
		r.status < 500 &&
		r.status !== 429 &&
		(r.body as { error?: string } | undefined)?.error !== "request_in_progress";

	async function handle(req: IncomingMessage, res: ServerResponse) {
		if (isDown) {
			req.socket.destroy();
			return;
		}
		const url = new URL(req.url ?? "/", "http://fake-crm");
		if (req.headers.authorization !== `Bearer ${serviceKey}`) {
			send(res, errorReply(401, "unauthenticated"));
			return;
		}
		const route = routes.find(
			(r) => r.method === req.method && r.pattern.test(url.pathname),
		);
		if (!route) {
			send(res, errorReply(404, "not_found"));
			return;
		}
		const match = route.pattern.exec(url.pathname)!;
		const fake: FakeRequest = {
			operation: route.operation,
			method: req.method ?? "GET",
			path: url.pathname,
			params: Object.fromEntries(
				route.names.map((n, i) => [n, decodeURIComponent(match[i + 1])]),
			),
			query: Object.fromEntries(url.searchParams),
			headers: Object.fromEntries(
				Object.entries(req.headers).map(([k, v]) => [
					k,
					Array.isArray(v) ? v.join(",") : v,
				]),
			),
			body: await readBody(req),
		};
		crm.requests.push(fake);
		const step = scripts.get(route.operation)?.shift() ?? { kind: "ok" };
		const key = fake.headers["idempotency-key"];
		if (route.needsKey && !key) {
			send(res, errorReply(400, "idempotency_key_required"));
			return;
		}
		const storeKey = key ? `${route.operation} ${key}` : undefined;
		const bodyText = JSON.stringify(fake.body ?? null);
		const previous = storeKey ? stored.get(storeKey) : undefined;
		if (previous && previous.body !== bodyText) {
			send(res, errorReply(422, "idempotency_key_reused"));
			return;
		}
		const keep = (reply: FakeReply) => {
			if (storeKey && storable(reply))
				stored.set(storeKey, { reply, body: bodyText });
			return reply;
		};

		const run = async (): Promise<FakeReply> => {
			if (previous) return previous.reply;
			const handler = handlers.get(route.operation);
			return keep(
				handler
					? await handler(fake, crm)
					: errorReply(501, "not_implemented_in_fake"),
			);
		};
		const respond = async () => send(res, await run(), !!previous);

		switch (step.kind) {
			case "ok":
				return respond();
			case "reply":
				return send(res, step.reply);
			case "error":
				return send(
					res,
					errorReply(step.status, step.error, step.extra, step.retryAfter),
				);
			case "quote_changed": {
				// QĐ15: only a direct (sync) order is refused; a queued one is created at the CRM price, priceReview.
				if (
					(fake.body as { submittedVia?: string })?.submittedVia === "queued"
				) {
					const reply = await run();
					const body = reply.body as { priceReview?: boolean } | undefined;
					if (body && reply.status === 201) {
						body.priceReview = true;
						const ref = (fake.body as { externalRef?: string }).externalRef;
						const order = ref ? crm.state.orders.get(ref) : undefined;
						if (order) order.priceReview = true;
					}
					return send(res, reply, !!previous);
				}
				if (previous) return send(res, previous.reply, true);
				return send(
					res,
					keep(errorReply(422, "quote_changed", { quote: step.quote ?? {} })),
				);
			}
			case "out_of_stock": {
				if (previous) return send(res, previous.reply, true);
				return send(
					res,
					keep(
						errorReply(409, "out_of_stock", {
							variantId: step.variantId,
							available: step.available ?? 0,
						}),
					),
				);
			}
			case "hang":
				if (step.ms !== undefined) {
					const t = setTimeout(() => {
						timers.delete(t);
						if (!res.destroyed) void respond();
					}, step.ms);
					timers.add(t);
				}
				return;
			case "lose-answer":
				await run();
				req.socket.destroy();
				return;
			case "drop":
				req.socket.destroy();
				return;
			case "stall-body":
				res.writeHead(200, { "Content-Type": "application/json" });
				res.write('{"items":[');
				return;
		}
	}

	const server = createServer((req, res) => {
		handle(req, res).catch(() => {
			if (!res.headersSent) send(res, errorReply(500, "internal"));
		});
	});
	server.on("connection", (s) => {
		sockets.add(s);
		s.on("close", () => sockets.delete(s));
		if (isDown) s.destroy();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	crm.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return crm;
}
