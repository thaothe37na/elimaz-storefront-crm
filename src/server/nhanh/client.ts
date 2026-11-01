import { z } from "zod";

// Nhanh POS Open API v3 transport (https://developers.nhanh.group/pos/).
// Every call is POST + JSON to {base}/v3.0/{path}?appId=&businessId= with the access token in Authorization.
// Website scope is read + order/add, plus the birthday gift coupons (owner 01/11/2026: "voucher tạo trong nhanh"):
// promotion/batchadd creates one gift campaign and promotion/couponupdate marks its codes given or used. Nothing here
// can edit, cancel or delete orders, products or customers.
export const ALLOWED_PATHS = [
	"app/checkaccesstoken",
	"business/depot",
	"product/list",
	"product/detail",
	"product/category",
	"product/inventory",
	// Brand names ("Thương hiệu") for the product page; read-only list.
	"product/brand",
	"shipping/carrier",
	"shipping/location",
	"shipping/fee",
	"order/list",
	"order/add",
	// Deleted-orders log (read-only): a website order staff delete in Nhanh is shown as under review.
	"order/deleted",
	// Promotions are read here; the two writes below serve only the birthday gift (server/birthday).
	"promotion/batch",
	"promotion/couponcode",
	"promotion/couponproduct",
	"promotion/pricelist",
	"promotion/pricelistproduct",
	"promotion/batchadd",
	"promotion/couponupdate",
] as const;
const WRITE_PATHS: readonly string[] = [
	"order/add",
	"promotion/batchadd",
	"promotion/couponupdate",
];
export type NhanhPath = (typeof ALLOWED_PATHS)[number];

export class NhanhError extends Error {
	constructor(
		public code: string,
		public detail?: unknown,
	) {
		super(code);
	}
}
// The request may have reached Nhanh; the caller must recover with the same appOrderId, never a new one.
export class NhanhUnknownOutcome extends NhanhError {
	constructor(detail?: unknown) {
		super("NHANH_UNKNOWN_OUTCOME", detail);
	}
}

const envelope = z.object({
	code: z.union([z.literal(0), z.literal(1)]),
	data: z.unknown().optional(),
	paginator: z
		.object({ next: z.unknown().optional() })
		.partial()
		.nullable()
		.optional(),
	errorCode: z.string().optional(),
	messages: z.unknown().optional(),
	message: z.unknown().optional(),
	warning: z.unknown().optional(),
});

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export type NhanhClientOptions = {
	appId: number;
	businessId: number;
	accessToken: string;
	baseUrl?: string;
	fetch?: Fetch;
	timeoutMs?: number;
	now?: () => number;
	readOnly?: boolean;
};

export function createNhanhClient(options: NhanhClientOptions) {
	const base = (options.baseUrl ?? "https://pos.open.nhanh.vn").replace(
		/\/$/,
		"",
	);
	const doFetch: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
	const now = options.now ?? (() => Date.now());
	// Rate limit is per appId+businessId+URL; respect unlockedAt instead of retrying (retries extend the lock).
	const lockedUntil = new Map<NhanhPath, number>();

	async function call<T = unknown>(path: NhanhPath, body: unknown = {}) {
		if (!ALLOWED_PATHS.includes(path))
			throw new NhanhError("NHANH_PATH_NOT_ALLOWED");
		const locked = lockedUntil.get(path);
		if (locked && locked > now())
			throw new NhanhError("RATE_LIMITED", { unlockedAt: locked });
		const url = `${base}/v3.0/${path}?appId=${options.appId}&businessId=${options.businessId}`;
		const write = WRITE_PATHS.includes(path);
		// Refused before any network call, so a read-only trial can never write to Nhanh.
		if (write && options.readOnly) throw new NhanhError("NHANH_READ_ONLY");
		let response: Response;
		try {
			response = await doFetch(url, {
				method: "POST",
				headers: {
					Authorization: options.accessToken,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
				redirect: "error",
			});
		} catch (e) {
			if (write) throw new NhanhUnknownOutcome(String(e));
			throw new NhanhError("CRM_UNAVAILABLE", String(e));
		}
		let json: unknown;
		try {
			json = await response.json();
		} catch {
			if (write) throw new NhanhUnknownOutcome({ status: response.status });
			throw new NhanhError("CRM_UNAVAILABLE", { status: response.status });
		}
		const parsed = envelope.safeParse(json);
		if (!parsed.success) {
			if (write) throw new NhanhUnknownOutcome({ status: response.status });
			throw new NhanhError("CRM_UNAVAILABLE", { status: response.status });
		}
		const r = parsed.data;
		if (r.code === 1)
			return {
				data: r.data as T,
				next: r.paginator?.next ?? null,
				warning: r.warning,
			};
		const code = r.errorCode ?? "NHANH_ERROR";
		const limited = code === "ERR_429" || code === "ERR_EXCEEDED_RATE_LIMIT";
		// Nhanh answers its own refusals with HTTP 200. A server error (5xx) during a write may have created the
		// order before failing, so it is an unknown outcome, never a definite refusal the shopper may retry anew.
		if (write && !limited && response.status >= 500)
			throw new NhanhUnknownOutcome({ status: response.status, code });
		if (limited) {
			const info = z
				.object({
					unlockedAt: z.number().optional(),
					lockedSeconds: z.number().optional(),
				})
				.safeParse(r.data);
			const until =
				info.success && info.data.unlockedAt
					? info.data.unlockedAt * 1000
					: now() +
						(info.success && info.data.lockedSeconds
							? info.data.lockedSeconds * 1000
							: 30000);
			lockedUntil.set(path, until);
			throw new NhanhError("RATE_LIMITED", { unlockedAt: until });
		}
		// Messages may echo submitted values; keep only the code and field names.
		const fields =
			r.messages && typeof r.messages === "object"
				? Object.keys(r.messages as object)
				: [];
		throw new NhanhError(code, { fields });
	}

	// Follow paginator.next exactly as returned (object or array), stopping when it is null/absent.
	async function* pages<T>(
		path: NhanhPath,
		filters: unknown,
		size = 100,
		maxPages = 1000,
	) {
		let next: unknown = null;
		for (let page = 0; page < maxPages; page++) {
			const r = await call<T[]>(path, {
				filters,
				paginator: { size, ...(next ? { next } : {}) },
			});
			yield r.data ?? [];
			if (
				!r.next ||
				(typeof r.next === "object" && !Object.keys(r.next as object).length)
			)
				return;
			next = r.next;
		}
		throw new NhanhError("NHANH_PAGINATION_LIMIT");
	}

	return { call, pages };
}

// Docs show arrays, but the live API returns JSON strings: depotIds "[228219]",
// permissions '{"pos":["productList",…],"vpage":[]}'. Normalise any of these to a flat list.
function flatList(v: unknown): unknown[] {
	if (v == null || v === "") return [];
	if (Array.isArray(v)) return v.flatMap(flatList);
	if (typeof v === "object") return Object.values(v).flatMap(flatList);
	if (typeof v === "string") {
		try {
			const parsed: unknown = JSON.parse(v);
			if (typeof parsed === "object" && parsed !== null)
				return flatList(parsed);
		} catch {
			/* plain text such as "All" or "1,2" */
		}
		return v
			.split(",")
			.map((x) => x.trim())
			.filter(Boolean);
	}
	return [v];
}
const tokenList = z.preprocess(flatList, z.array(z.unknown()));

// OAuth step 3: exchange the one-time accessCode (valid 10 minutes) for a one-year token.
export async function exchangeAccessCode(options: {
	appId: number;
	secretKey: string;
	accessCode: string;
	baseUrl?: string;
	fetch?: Fetch;
}) {
	const base = (options.baseUrl ?? "https://pos.open.nhanh.vn").replace(
		/\/$/,
		"",
	);
	const doFetch: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
	const response = await doFetch(
		`${base}/v3.0/app/getaccesstoken?appId=${options.appId}`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				accessCode: options.accessCode,
				secretKey: options.secretKey,
			}),
			signal: AbortSignal.timeout(15000),
			redirect: "error",
		},
	);
	const json = (await response.json().catch(() => null)) as Record<
		string,
		unknown
	> | null;
	const parsed = z
		.object({
			code: z.literal(1),
			data: z.object({
				accessToken: z.string().min(32),
				expiredAt: z.number().int().positive(),
				businessId: z.number().int().positive(),
				depotIds: tokenList,
				permissions: tokenList,
			}),
		})
		.safeParse(json);
	// Detail never carries the token or secret: Nhanh's error code/messages, or which fields did not match.
	if (!parsed.success)
		throw new NhanhError("NHANH_TOKEN_EXCHANGE_FAILED", {
			status: response.status,
			code: json?.code,
			errorCode: json?.errorCode,
			messages: json?.messages,
			fields: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.code}`),
		});
	return parsed.data.data;
}
