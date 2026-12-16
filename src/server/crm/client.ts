// Server-side client for the CRM web API (/api/v1/web/*, Task 210, M5-27). Only the storefront server uses it:
// the service key (CRM_SERVICE_KEY) is held in this closure, sent only as the Authorization header to paths under
// /api/v1/web/, and never put in a result, an error or a log line.
// Retrying is the caller's job: this client never invents an Idempotency-Key, so a resend with the key the caller
// passed again reaches the same stored answer on the CRM (ADR-41).
import type { components } from "./contracts.gen";
import { type CrmResult, classifyFailure, networkCause } from "./errors";

export type { CrmFailure, CrmResult } from "./errors";
/** Schemas of the CRM web contract, generated from contracts/crm-openapi.yaml. */
export type CrmSchemas = components["schemas"];

export const DEFAULT_CRM_TIMEOUT_MS = 4000;

export type CrmClientOptions = {
	baseUrl: string;
	serviceKey: string;
	fetchImpl?: typeof fetch;
	/** Whole request including the body; default 4000 ms. */
	timeoutMs?: number;
};

export type CrmPostOptions = {
	/** Sent as Idempotency-Key, unchanged on every attempt (the CRM stores the answer per key). */
	idempotencyKey?: string;
	/** Attempt number (1, 2, …), sent as X-Attempt (QĐ21: from 2 the CRM returns a stored flash-sale result). */
	attempt?: number;
	/** Extra request headers (X-Web-Account-Id on the affiliate portal paths); never from the browser. */
	headers?: Record<string, string>;
};

export type CrmClient = {
	get<T>(
		path: string,
		query?: Record<string, string>,
		etag?: string,
		headers?: Record<string, string>,
	): Promise<CrmResult<T>>;
	post<T>(
		path: string,
		body: unknown,
		opts?: CrmPostOptions,
	): Promise<CrmResult<T>>;
	put<T>(
		path: string,
		body: unknown,
		opts?: CrmPostOptions,
	): Promise<CrmResult<T>>;
	/** POST raw bytes (webUploadRequestFile, Task 213): the body is the file, Content-Type its media type. */
	postBytes<T>(
		path: string,
		bytes: Uint8Array<ArrayBuffer>,
		contentType: string,
		opts?: CrmPostOptions,
	): Promise<CrmResult<T>>;
};

// Only web paths, already percent-encoded by the caller: no "..", no scheme or host, no query (use `query`).
const WEB_PATH = /^\/api\/v1\/web\/[A-Za-z0-9._~%/-]+$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{1,128}$/;

export function createCrmClient(o: CrmClientOptions): CrmClient {
	const serviceKey = o.serviceKey;
	if (!serviceKey) throw new Error("CRM client: service key is empty");
	const base = new URL(o.baseUrl);
	if (base.protocol !== "https:" && base.protocol !== "http:")
		throw new Error("CRM client: base URL must be http(s)");
	const fetchImpl = o.fetchImpl ?? fetch;
	const timeoutMs = o.timeoutMs ?? DEFAULT_CRM_TIMEOUT_MS;

	const basePath = base.pathname.replace(/\/+$/, "");
	function url(path: string, query?: Record<string, string>) {
		const refuse = () =>
			new Error(`CRM client: not a web API path: ${path.slice(0, 80)}`);
		// %2e is a dot to the URL parser: "/web/%2e%2e/orders" would become "/api/v1/orders".
		if (
			!WEB_PATH.test(path) ||
			/%2e/i.test(path) ||
			path.split("/").some((s) => s === ".." || s === ".")
		)
			throw refuse();
		const u = new URL(basePath + path, base.origin);
		// Belt and braces: whatever the parser did, the key only goes to <base>/api/v1/web/… on the CRM host.
		if (
			u.origin !== base.origin ||
			!u.pathname.startsWith(`${basePath}/api/v1/web/`)
		)
			throw refuse();
		for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
		return u;
	}

	async function send<T>(
		method: "GET" | "POST" | "PUT",
		target: URL,
		headers: Record<string, string>,
		body?: string | Uint8Array<ArrayBuffer>,
	): Promise<CrmResult<T>> {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		try {
			let res: Response;
			try {
				res = await fetchImpl(target, {
					method,
					headers: {
						Accept: "application/json",
						Authorization: `Bearer ${serviceKey}`,
						...headers,
					},
					body,
					signal: controller.signal,
					redirect: "error", // never follow a redirect with the key on it
					cache: "no-store",
				});
			} catch (err) {
				return {
					ok: false,
					kind: "unreachable",
					cause: controller.signal.aborted ? "timeout" : networkCause(err),
				};
			}
			const etag = res.headers.get("etag") ?? undefined;
			if (res.status === 304) {
				await res.body?.cancel().catch(() => {});
				return {
					ok: true,
					status: 304,
					data: undefined,
					replayed: false,
					etag,
					notModified: true,
				};
			}
			let text: string;
			try {
				text = await res.text();
			} catch {
				return {
					ok: false,
					kind: "unreachable",
					cause: controller.signal.aborted ? "timeout" : "bad_response",
				};
			}
			let parsed: unknown;
			try {
				parsed = text ? JSON.parse(text) : undefined;
			} catch {
				if (res.ok)
					return { ok: false, kind: "unreachable", cause: "bad_response" };
				parsed = undefined; // an error page from a proxy: classify by status alone
			}
			if (res.ok)
				return {
					ok: true,
					status: res.status,
					data: parsed as T,
					replayed: res.headers.get("idempotent-replayed") === "true",
					etag,
				};
			return classifyFailure(
				res.status,
				res.headers.get("retry-after"),
				parsed,
			);
		} finally {
			clearTimeout(timer);
		}
	}

	return {
		// async: a refused path or key comes back as a rejected promise, never a synchronous throw.
		async get<T>(
			path: string,
			query?: Record<string, string>,
			etag?: string,
			headers: Record<string, string> = {},
		) {
			const target = url(path, query);
			return send<T>("GET", target, {
				...headers,
				...(etag ? { "If-None-Match": etag } : {}),
			});
		},
		async put<T>(path: string, body: unknown, opts: CrmPostOptions = {}) {
			const target = url(path);
			const headers = writeHeaders("application/json", opts);
			return send<T>("PUT", target, headers, JSON.stringify(body));
		},
		async post<T>(path: string, body: unknown, opts: CrmPostOptions = {}) {
			const target = url(path);
			const headers = writeHeaders("application/json", opts);
			return send<T>("POST", target, headers, JSON.stringify(body));
		},
		async postBytes<T>(
			path: string,
			bytes: Uint8Array<ArrayBuffer>,
			contentType: string,
			opts: CrmPostOptions = {},
		) {
			const target = url(path);
			if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(contentType))
				throw new Error("CRM client: bad Content-Type");
			return send<T>("POST", target, writeHeaders(contentType, opts), bytes);
		},
	};

	function writeHeaders(contentType: string, opts: CrmPostOptions) {
		const headers: Record<string, string> = {
			...opts.headers,
			"Content-Type": contentType,
		};
		if (opts.idempotencyKey !== undefined) {
			if (!IDEMPOTENCY_KEY.test(opts.idempotencyKey))
				throw new Error(
					"CRM client: Idempotency-Key must match ^[A-Za-z0-9_-]{1,128}$",
				);
			headers["Idempotency-Key"] = opts.idempotencyKey;
		}
		if (opts.attempt !== undefined) {
			if (!Number.isInteger(opts.attempt) || opts.attempt < 1)
				throw new Error("CRM client: attempt must be a positive integer");
			headers["X-Attempt"] = String(opts.attempt);
		}
		return headers;
	}
}
