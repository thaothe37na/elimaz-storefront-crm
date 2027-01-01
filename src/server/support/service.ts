import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import sharp from "sharp";
import type { z } from "zod";
import { reasons } from "../../features/support/client";
import {
	type ExchangeEligibility,
	requestInput,
	type ServiceRequest,
} from "../../features/support/contracts";
import { CommerceError } from "../commerce/service";
import type { CrmClient } from "../crm/client";
import { cancelOrder as crmCancelOrder, orderView } from "../crm/orders";
import {
	createRequest,
	crmVariant,
	listRequests,
	mapCrmRequest,
	replyRequest,
	requestErrorOf,
	stateOf,
	toCrmRequest,
	uploadRequestFile,
	windowDaysOf,
	withdrawRequest,
} from "../crm/support";
import { customerReply, customerReplyInput } from "./staff";

type OrderEvidence = {
	/** "crm": the order lives in the CRM (Task 212); its requests go there too (Task 213). */
	source?: string;
	status: string;
	createdAt: string;
	deliveredAt?: string;
	lines: { variantId: string; quantity: number }[];
};
type Access = { scope: string; order: OrderEvidence };
type Attachment = {
	ref: string;
	scope: string;
	orderRef: string;
	requestRef: string | null;
	bytes: number;
	createdAt: number;
	/** The CRM's id of this photo (webUploadRequestFile), CRM orders only. */
	crmFileId?: string | null;
};
/** A request of a CRM order: the CRM's ref, who may see it, and the last copy read (shown while the CRM is down). */
type CrmRow = {
	ref: string;
	scope: string;
	order_ref: string;
	key_hash: string | null;
	fingerprint: string | null;
	payload: string;
	created_at: number;
	/** 1: never reached the CRM as a request (an order the CRM cancelled at once). */
	local: number;
};
const maxBytes = 5 * 1024 * 1024;
const day = 86400000;
/** Exchange window in days from successful delivery (spec 22/Q06); configurable, default 7. */
export function exchangeWindowDays(
	env: Record<string, string | undefined> = process.env,
) {
	const days = Number(env.EXCHANGE_WINDOW_DAYS);
	return Number.isInteger(days) && days > 0 && days <= 60 ? days : 7;
}
/** States that still hold quantity: a cancelled or rejected request frees its lines. */
const closedStates = new Set(["CANCELLED", "REJECTED"]);
const photoReasons = new Set(["DEFECT", "WRONG_ITEM"]);
const hash = (value: string) =>
	createHash("sha256").update(value).digest("hex");
const crmColumnReady = new Set<string>();
export function createSupport({
	dataDir,
	authorizeOrder,
	exchangeDays = exchangeWindowDays(),
	crm,
}: {
	dataDir: string;
	authorizeOrder: (orderRef: string) => Promise<Access>;
	exchangeDays?: number;
	/** COMMERCE_SOURCE=crm (Task 213): requests of CRM orders go to the CRM; other orders stay on the website. */
	crm?: { client: CrmClient };
}) {
	const dir = resolve(dataDir),
		files = join(dir, "support-files"),
		database = join(dir, "commerce.sqlite");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	mkdirSync(files, { recursive: true, mode: 0o700 });
	function withDb<T>(fn: (db: Database.Database) => T): T {
		const db = new Database(database, { timeout: 5000 });
		try {
			chmodSync(database, 0o600);
			db.pragma("journal_mode=WAL");
			db.pragma("synchronous=FULL");
			db.exec(
				`CREATE TABLE IF NOT EXISTS support_requests(ref TEXT PRIMARY KEY,scope TEXT NOT NULL,order_ref TEXT NOT NULL,key_hash TEXT NOT NULL,fingerprint TEXT NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload)),created_at INTEGER NOT NULL,UNIQUE(scope,key_hash));CREATE INDEX IF NOT EXISTS support_order_scope ON support_requests(scope,order_ref,created_at);CREATE TABLE IF NOT EXISTS support_attachments(ref TEXT PRIMARY KEY,scope TEXT NOT NULL,orderRef TEXT NOT NULL,requestRef TEXT,bytes INTEGER NOT NULL,createdAt INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS support_upload_scope ON support_attachments(scope,orderRef,createdAt);CREATE TABLE IF NOT EXISTS support_crm(ref TEXT PRIMARY KEY,scope TEXT NOT NULL,order_ref TEXT NOT NULL,key_hash TEXT,fingerprint TEXT,payload TEXT NOT NULL CHECK(json_valid(payload)),created_at INTEGER NOT NULL,local INTEGER NOT NULL DEFAULT 0);CREATE UNIQUE INDEX IF NOT EXISTS support_crm_key ON support_crm(scope,key_hash) WHERE key_hash IS NOT NULL;CREATE INDEX IF NOT EXISTS support_crm_order ON support_crm(scope,order_ref,created_at);`,
			);
			// crm mode only: the live website (and a rollback to it) inserts 6 values into this table.
			if (crm && !crmColumnReady.has(database)) {
				const columns = db
					.prepare("PRAGMA table_info(support_attachments)")
					.all() as { name: string }[];
				if (!columns.some((c) => c.name === "crmFileId"))
					try {
						db.exec(
							"ALTER TABLE support_attachments ADD COLUMN crmFileId TEXT",
						);
					} catch (e) {
						// Another process added it first.
						if (!/duplicate column/i.test(String(e))) throw e;
					}
				crmColumnReady.add(database);
			}
			return fn(db);
		} finally {
			db.close();
		}
	}
	const attachmentRow = (db: Database.Database, ref: string) =>
		db.prepare("SELECT * FROM support_attachments WHERE ref=?").get(ref) as
			| Attachment
			| undefined;
	const publicAttachment = (row: Attachment) => ({
		ref: row.ref,
		mime: "image/webp" as const,
		bytes: row.bytes,
	});
	async function authorizedCase(ref: string) {
		const found = withDb((db) => {
			const local = db
				.prepare(
					"SELECT scope,order_ref,payload FROM support_requests WHERE ref=?",
				)
				.get(ref) as
				| { scope: string; order_ref: string; payload: string }
				| undefined;
			if (local) return { row: local, crmRow: undefined };
			const crmRow = crmRowOf(db, ref);
			return { row: crmRow, crmRow };
		});
		const row = found.row;
		if (!row) throw new CommerceError("NOT_FOUND", 404);
		const access = await authorizeOrder(row.order_ref);
		if (row.scope !== access.scope) throw new CommerceError("NOT_FOUND", 404);
		return { row, access, crmRow: found.crmRow };
	}
	const crmRowOf = (db: Database.Database, ref: string) =>
		db.prepare("SELECT * FROM support_crm WHERE ref=?").get(ref) as
			| CrmRow
			| undefined;
	const crmClient = (order: OrderEvidence) =>
		crm && order.source === "crm" ? crm.client : null;
	const crmAttachments = (db: Database.Database, ref: string) =>
		(
			db
				.prepare(
					"SELECT * FROM support_attachments WHERE requestRef=? ORDER BY createdAt",
				)
				.all(ref) as Attachment[]
		).map(publicAttachment);
	const unavailable = () => new CommerceError("CRM_UNAVAILABLE", 503);
	const refused = (what: string, error: string) => {
		// The CRM's machine code only: never the customer's text.
		console.warn("[crm] support refused", what, error);
		const e = requestErrorOf(error);
		return new CommerceError(e.code, e.status);
	};
	/**
	 * The order's requests from the CRM, kept as the last copy (new refs, e.g. made by staff, are remembered so their
	 * page opens). null: the CRM did not answer.
	 */
	async function crmRefresh(
		client: CrmClient,
		scope: string,
		orderRef: string,
	): Promise<ServiceRequest[] | null> {
		const r = await listRequests(client, orderRef);
		if (r.kind !== "ok") return null;
		return withDb((db) =>
			db
				.transaction(() =>
					r.list.items.flatMap((item) => {
						const known = crmRowOf(db, item.ref);
						if (
							known &&
							(known.scope !== scope || known.order_ref !== orderRef)
						)
							return [];
						const mapped = mapCrmRequest(
							item,
							orderRef,
							crmAttachments(db, item.ref),
						);
						if (!mapped) return [];
						if (known)
							db.prepare("UPDATE support_crm SET payload=? WHERE ref=?").run(
								JSON.stringify(mapped),
								item.ref,
							);
						else
							db.prepare(
								"INSERT INTO support_crm(ref,scope,order_ref,payload,created_at) VALUES(?,?,?,?,?)",
							).run(
								item.ref,
								scope,
								orderRef,
								JSON.stringify(mapped),
								Date.parse(mapped.createdAt),
							);
						return [mapped];
					}),
				)
				.immediate(),
		);
	}
	/** One CRM request, fresh when the CRM answers, else the last copy. */
	async function crmCase(client: CrmClient, row: CrmRow) {
		if (!row.local) {
			const list = await crmRefresh(client, row.scope, row.order_ref);
			const hit = list?.find((r) => r.ref === row.ref);
			if (hit) return hit;
		}
		const latest = withDb((db) => crmRowOf(db, row.ref)) ?? row;
		return JSON.parse(latest.payload) as ServiceRequest;
	}
	/** Form checks that need no stored data (both the website and the CRM path). */
	function checkShape(
		body: Omit<z.infer<typeof requestInput>, "idempotencyKey">,
		order: OrderEvidence,
		/** CRM orders: whether a cancel is still possible is the CRM's call (a resend after it cancelled must reach it). */
		crmCancel = false,
	) {
		if (
			new Set(body.items.map((x) => x.variantId)).size !== body.items.length ||
			new Set(body.attachmentRefs).size !== body.attachmentRefs.length
		)
			throw new CommerceError("INVALID_INPUT");
		for (const item of body.items) {
			const purchased = order.lines.find(
				(line) => line.variantId === item.variantId,
			);
			if (!purchased || item.quantity > purchased.quantity)
				throw new CommerceError("INVALID_INPUT");
		}
		if (
			body.type === "CANCEL" &&
			(!["CHANGED_MIND", "DUPLICATE", "ADDRESS_CHANGE", "OTHER"].includes(
				body.reason,
			) ||
				body.items.length)
		)
			throw new CommerceError("INVALID_INPUT");
		if (
			body.type === "CANCEL" &&
			!crmCancel &&
			![
				"AwaitingConfirmation",
				"AwaitingPayment",
				"Confirmed",
				"Preparing",
				"AwaitingPickup",
				"InTransit",
			].includes(order.status)
		)
			throw new CommerceError("NOT_ELIGIBLE", 409);
		if (body.type !== "EXCHANGE" && body.conditionConfirmed)
			throw new CommerceError("INVALID_INPUT");
		if (
			body.type !== "EXCHANGE" &&
			body.items.some((i) => i.reason || i.wantVariantId || i.note)
		)
			throw new CommerceError("INVALID_INPUT");
		if (body.type === "EXCHANGE") {
			if (
				!["SIZE", "QUALITY", "WRONG_ITEM", "OTHER"].includes(body.reason) ||
				!body.items.length ||
				body.conditionConfirmed !== true
			)
				throw new CommerceError("INVALID_INPUT");
			for (const item of body.items) {
				// Each line: a reason, "Khác" explained, and a wish (other size/colour or a note).
				if (
					!item.reason ||
					(item.reason === "OTHER" && (item.note ?? "").length < 3) ||
					(!item.wantVariantId && (item.note ?? "").length < 3)
				)
					throw new CommerceError("INVALID_INPUT");
			}
			if (
				body.items.some((i) => photoReasons.has(i.reason ?? "")) &&
				!body.attachmentRefs.length
			)
				throw new CommerceError("PHOTO_REQUIRED");
		}
	}
	/**
	 * A request for a CRM order (Task 213). Cancel → webCancelOrder (cancelled at once while no carrier has it, else a
	 * cancel request for staff); exchange, question → webCreateRequest with the photos' CRM ids. The key sent to the
	 * CRM is the same hash the website keys its own copy by, so a resend gets the CRM's stored answer.
	 */
	async function createCrm(
		client: CrmClient,
		order: OrderEvidence,
		orderRef: string,
		scope: string,
		keyHash: string,
		fingerprint: string,
		body: Omit<z.infer<typeof requestInput>, "idempotencyKey">,
	): Promise<ServiceRequest> {
		const before = withDb(
			(db) =>
				db
					.prepare("SELECT * FROM support_crm WHERE scope=? AND key_hash=?")
					.get(scope, keyHash) as CrmRow | undefined,
		);
		if (before) {
			if (before.fingerprint !== fingerprint)
				throw new CommerceError("IDEMPOTENCY_CONFLICT", 409);
			return JSON.parse(before.payload) as ServiceRequest;
		}
		// Window, quantities left and the daily limit are the CRM's to decide (window_closed, qty_exceeded, too_fast).
		// The lines are the CRM's, as in crmEligibility: staff may have changed the order since the website's copy.
		const view = body.items.length ? await orderView(client, orderRef) : null;
		checkShape(
			body,
			view?.lines.length ? { ...order, lines: crmLines(view) } : order,
			true,
		);
		const attachments = withDb((db) =>
			body.attachmentRefs.map((ref) => {
				const row = attachmentRow(db, ref);
				if (
					!row ||
					row.scope !== scope ||
					row.orderRef !== orderRef ||
					row.requestRef ||
					!row.crmFileId ||
					row.createdAt < Date.now() - 86400000
				)
					throw new CommerceError("INVALID_ATTACHMENT");
				return row;
			}),
		);
		const now = new Date().toISOString();
		const base = {
			orderRef,
			type: body.type,
			reason: body.reason,
			message: body.message,
			items: body.items,
			createdAt: now,
			updatedAt: now,
			attachments: attachments.map(publicAttachment),
			replies: [],
		};
		let result: ServiceRequest;
		let local = 0;
		if (body.type === "CANCEL") {
			// webCancelOrder takes a note only (≤ 500), no reason: the one the shopper chose leads it in the form's own
			// words ("Lý do khác" says nothing, so the message goes alone). Photos stay on the website.
			const note =
				body.reason === "OTHER"
					? body.message
					: `Lý do: ${reasons[body.reason]}. ${body.message}`;
			const r = await crmCancelOrder(
				client,
				orderRef,
				keyHash,
				note.slice(0, 500),
			);
			// 401/403/404 (key, permission, order not in the CRM yet): try again later, not "not eligible".
			if (
				r.kind === "later" ||
				(r.kind === "refused" && [401, 403, 404].includes(r.status))
			)
				throw unavailable();
			if (r.kind === "refused") throw refused("cancel", r.error);
			if (r.cancelled) {
				result = { ref: `HUY-${randomUUID()}`, ...base, state: "RESOLVED" };
				local = 1;
			} else result = { ref: r.requestRef, ...base, state: "RECEIVED" };
		} else {
			const request = toCrmRequest(
				body,
				attachments.map((a) => a.crmFileId as string),
			);
			if (!request) throw new CommerceError("INVALID_INPUT");
			const r = await createRequest(client, orderRef, request, keyHash);
			if (r.kind === "later") throw unavailable();
			if (r.kind === "refused") throw refused("request", r.error);
			result = {
				ref: r.data.ref,
				...base,
				state: stateOf(r.data.status) ?? "RECEIVED",
			};
		}
		return withDb((db) =>
			db
				.transaction(() => {
					const raced = db
						.prepare("SELECT * FROM support_crm WHERE scope=? AND key_hash=?")
						.get(scope, keyHash) as CrmRow | undefined;
					if (raced) return JSON.parse(raced.payload) as ServiceRequest;
					const known = crmRowOf(db, result.ref);
					// The CRM gave back a request it already had (one open cancel request per order): show that one.
					if (known) return JSON.parse(known.payload) as ServiceRequest;
					db.prepare(
						"INSERT INTO support_crm(ref,scope,order_ref,key_hash,fingerprint,payload,created_at,local) VALUES(?,?,?,?,?,?,?,?)",
					).run(
						result.ref,
						scope,
						orderRef,
						keyHash,
						fingerprint,
						JSON.stringify(result),
						Date.now(),
						local,
					);
					for (const file of attachments)
						db.prepare(
							"UPDATE support_attachments SET requestRef=? WHERE ref=?",
						).run(result.ref, file.ref);
					return result;
				})
				.immediate(),
		);
	}
	/** Quantity per variant already held by open exchange requests for this order. */
	function requestedQuantities(
		db: Database.Database,
		scope: string,
		orderRef: string,
	) {
		const held = new Map<string, number>();
		for (const row of db
			.prepare(
				"SELECT payload FROM support_requests WHERE scope=? AND order_ref=?",
			)
			.all(scope, orderRef) as { payload: string }[]) {
			const request = JSON.parse(row.payload) as ServiceRequest;
			if (request.type !== "EXCHANGE" || closedStates.has(request.state))
				continue;
			for (const item of request.items)
				held.set(
					item.variantId,
					(held.get(item.variantId) ?? 0) + item.quantity,
				);
		}
		return held;
	}
	function windowState(order: OrderEvidence, now = Date.now()) {
		const delivered = Date.parse(order.deliveredAt ?? "");
		if (
			order.status !== "Delivered" ||
			!Number.isFinite(delivered) ||
			delivered > now
		)
			return { open: false as const, reason: "NOT_DELIVERED" as const };
		const deadline = delivered + exchangeDays * day;
		return {
			open: now <= deadline,
			reason: now <= deadline ? undefined : ("EXPIRED" as const),
			deliveredAt: new Date(delivered).toISOString(),
			deadline: new Date(deadline).toISOString(),
		};
	}
	async function authorizedFile(ref: string) {
		const row = withDb((db) => attachmentRow(db, ref));
		if (!row) throw new CommerceError("NOT_FOUND", 404);
		const access = await authorizeOrder(row.orderRef);
		if (row.scope !== access.scope) throw new CommerceError("NOT_FOUND", 404);
		return row;
	}
	/** The pieces of a CRM order as the CRM has them now, one row per variant. */
	function crmLines(view: NonNullable<Awaited<ReturnType<typeof orderView>>>) {
		const byVariant = new Map<string, { quantity: number; left: number }>();
		for (const l of view.lines) {
			const id = `crm-${l.variantId}`;
			if (!crmVariant(id)) continue;
			const had = byVariant.get(id) ?? { quantity: 0, left: 0 };
			byVariant.set(id, {
				quantity: had.quantity + l.qty,
				left: had.left + Math.max(0, l.exchangeableQty),
			});
		}
		return [...byVariant].map(([variantId, v]) => ({ variantId, ...v }));
	}
	/** "Yêu cầu đổi hàng" for a CRM order: delivery day, deadline and quantity left are the CRM's (webGetOrder). */
	async function crmEligibility(
		client: CrmClient,
		orderRef: string,
	): Promise<ExchangeEligibility> {
		const view = await orderView(client, orderRef);
		if (!view) throw unavailable();
		const at = (s?: string) => {
			const t = s ? Date.parse(s) : NaN;
			return Number.isNaN(t) ? null : t;
		};
		const delivered = at(view.deliveredAt);
		const until = at(view.exchangeUntil);
		const open = delivered !== null && until !== null && Date.now() <= until;
		const lines = crmLines(view).map(({ variantId, quantity, left }) => {
			// Outside the window the CRM says 0 left; what was asked for is only known inside it.
			const remaining = open ? Math.min(left, quantity) : quantity;
			return {
				variantId,
				purchased: quantity,
				requested: quantity - remaining,
				remaining,
			};
		});
		const left = lines.some((l) => l.remaining > 0);
		return {
			eligible: open && left,
			...(open
				? left
					? {}
					: { reason: "NOTHING_LEFT" as const }
				: {
						reason:
							delivered === null || until === null
								? ("NOT_DELIVERED" as const)
								: ("EXPIRED" as const),
					}),
			windowDays:
				windowDaysOf(view.deliveredAt, view.exchangeUntil) ?? exchangeDays,
			...(delivered !== null
				? { deliveredAt: new Date(delivered).toISOString() }
				: {}),
			...(until !== null ? { deadline: new Date(until).toISOString() } : {}),
			lines,
		};
	}
	return {
		async create(orderRef: string, input: unknown) {
			const parsed = requestInput.safeParse(input);
			if (!parsed.success) throw new CommerceError("INVALID_INPUT");
			const { idempotencyKey, ...body } = parsed.data,
				{ scope, order } = await authorizeOrder(orderRef),
				keyHash = hash(orderRef + ":" + idempotencyKey),
				fingerprint = hash(JSON.stringify(body));
			const client = crmClient(order);
			if (client)
				return createCrm(
					client,
					order,
					orderRef,
					scope,
					keyHash,
					fingerprint,
					body,
				);
			return withDb((db) =>
				db
					.transaction(() => {
						const existing = db
							.prepare(
								"SELECT fingerprint,payload FROM support_requests WHERE scope=? AND key_hash=?",
							)
							.get(scope, keyHash) as
							| { fingerprint: string; payload: string }
							| undefined;
						if (existing) {
							if (existing.fingerprint !== fingerprint)
								throw new CommerceError("IDEMPOTENCY_CONFLICT", 409);
							return JSON.parse(existing.payload) as ServiceRequest;
						}
						checkShape(body, order);
						if (body.type === "EXCHANGE") {
							if (!windowState(order).open)
								throw new CommerceError("NOT_ELIGIBLE", 409);
							const held = requestedQuantities(db, scope, orderRef);
							for (const item of body.items) {
								const purchased =
									order.lines.find((l) => l.variantId === item.variantId)
										?.quantity ?? 0;
								if (item.quantity > purchased - (held.get(item.variantId) ?? 0))
									throw new CommerceError("NOT_ELIGIBLE", 409);
							}
						}
						const count = db
							.prepare(
								"SELECT count(*) n FROM support_requests WHERE scope=? AND order_ref=? AND created_at>?",
							)
							.get(scope, orderRef, Date.now() - 86400000) as { n: number };
						if (count.n >= 5) throw new CommerceError("RATE_LIMITED", 429);
						const attachments = body.attachmentRefs.map((ref) => {
							const row = attachmentRow(db, ref);
							if (
								!row ||
								row.scope !== scope ||
								row.orderRef !== orderRef ||
								row.requestRef ||
								row.createdAt < Date.now() - 86400000
							)
								throw new CommerceError("INVALID_ATTACHMENT");
							return row;
						});
						const now = new Date().toISOString(),
							result: ServiceRequest = {
								ref: "REQ-" + randomUUID(),
								orderRef,
								type: body.type,
								reason: body.reason,
								message: body.message,
								items: body.items,
								state: "RECEIVED",
								createdAt: now,
								updatedAt: now,
								attachments: attachments.map(publicAttachment),
								replies: [],
							};
						db.prepare(
							"INSERT INTO support_requests VALUES(?,?,?,?,?,?,?)",
						).run(
							result.ref,
							scope,
							orderRef,
							keyHash,
							fingerprint,
							JSON.stringify(result),
							Date.now(),
						);
						for (const file of attachments)
							db.prepare(
								"UPDATE support_attachments SET requestRef=? WHERE ref=?",
							).run(result.ref, file.ref);
						return result;
					})
					.immediate(),
			);
		},
		async list(orderRef: string) {
			const { scope, order } = await authorizeOrder(orderRef);
			const client = crmClient(order);
			if (client) {
				const fresh = await crmRefresh(client, scope, orderRef);
				const kept = withDb(
					(db) =>
						db
							.prepare(
								"SELECT * FROM support_crm WHERE scope=? AND order_ref=? ORDER BY created_at DESC",
							)
							.all(scope, orderRef) as CrmRow[],
				);
				// CRM down: the last copy of every request; else the CRM's list plus the cancels done at once.
				const rows = [
					...(fresh ?? []),
					...kept
						.filter((r) => !fresh || r.local)
						.map((r) => JSON.parse(r.payload) as ServiceRequest),
				];
				return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
			}
			return withDb((db) =>
				db
					.prepare(
						"SELECT payload FROM support_requests WHERE scope=? AND order_ref=? ORDER BY created_at DESC",
					)
					.all(scope, orderRef)
					.map(
						(row) =>
							JSON.parse(
								(row as { payload: string }).payload,
							) as ServiceRequest,
					),
			);
		},
		async uploads(orderRef: string) {
			const { scope } = await authorizeOrder(orderRef);
			return withDb((db) =>
				db
					.prepare(
						"SELECT * FROM support_attachments WHERE scope=? AND orderRef=? AND requestRef IS NULL AND createdAt>? ORDER BY createdAt",
					)
					.all(scope, orderRef, Date.now() - 86400000)
					.map((row) => publicAttachment(row as Attachment)),
			);
		},
		/** What the order page needs to offer "Yêu cầu đổi hàng" (spec 22/Q06). */
		async exchangeEligibility(orderRef: string): Promise<ExchangeEligibility> {
			const { scope, order } = await authorizeOrder(orderRef);
			const client = crmClient(order);
			if (client) return crmEligibility(client, orderRef);
			const window = windowState(order);
			const held = withDb((db) => requestedQuantities(db, scope, orderRef));
			const lines = order.lines.map((l) => {
				const requested = Math.min(held.get(l.variantId) ?? 0, l.quantity);
				return {
					variantId: l.variantId,
					purchased: l.quantity,
					requested,
					remaining: l.quantity - requested,
				};
			});
			const left = lines.some((l) => l.remaining > 0);
			return {
				eligible: window.open && left,
				...(window.open
					? left
						? {}
						: { reason: "NOTHING_LEFT" as const }
					: { reason: window.reason }),
				windowDays: exchangeDays,
				...(window.deliveredAt ? { deliveredAt: window.deliveredAt } : {}),
				...(window.deadline ? { deadline: window.deadline } : {}),
				lines,
			};
		},
		/** Customer withdraws a request that staff have not started on yet. */
		async cancel(ref: string) {
			const { row, access, crmRow } = await authorizedCase(ref);
			if (crmRow) {
				const client = crmClient(access.order);
				const current = JSON.parse(crmRow.payload) as ServiceRequest;
				if (current.state === "CANCELLED") return current;
				if (!client || crmRow.local)
					throw new CommerceError("NOT_ELIGIBLE", 409);
				const r = await withdrawRequest(
					client,
					crmRow.order_ref,
					ref,
					hash("withdraw:" + crmRow.order_ref + ":" + ref),
				);
				if (r.kind === "later") throw unavailable();
				if (r.kind === "refused") throw refused("withdraw", r.error);
				return crmCase(client, crmRow);
			}
			return withDb((db) =>
				db
					.transaction(() => {
						const current = db
							.prepare("SELECT payload FROM support_requests WHERE ref=?")
							.get(ref) as { payload: string };
						const request = JSON.parse(current.payload) as ServiceRequest;
						if (request.state === "CANCELLED") return request;
						if (request.state !== "RECEIVED")
							throw new CommerceError("NOT_ELIGIBLE", 409);
						const next: ServiceRequest = {
							...request,
							state: "CANCELLED",
							updatedAt: new Date().toISOString(),
						};
						db.prepare(
							"UPDATE support_requests SET payload=? WHERE ref=? AND scope=?",
						).run(JSON.stringify(next), ref, row.scope);
						return next;
					})
					.immediate(),
			);
		},
		async get(ref: string) {
			const { row, access, crmRow } = await authorizedCase(ref);
			const client = crmRow ? crmClient(access.order) : null;
			if (crmRow && client) return crmCase(client, crmRow);
			return JSON.parse(row.payload) as ServiceRequest;
		},
		/** Customer answers a "Cần bổ sung thông tin" request; staff see it in the operator area. */
		async reply(ref: string, input: unknown) {
			const { access, crmRow } = await authorizedCase(ref);
			if (crmRow) {
				const parsed = customerReplyInput.safeParse(input);
				if (!parsed.success) throw new CommerceError("INVALID_INPUT");
				const client = crmClient(access.order);
				if (!client || crmRow.local)
					throw new CommerceError("NOT_ELIGIBLE", 409);
				// The key names the staff question being answered (staff must write when asking for more, Task 450):
				// a double tap or lost answer reuses it, the same words to a later question do not.
				const current = (
					await crmRefresh(client, crmRow.scope, crmRow.order_ref)
				)?.find((x) => x.ref === ref);
				if (!current) throw unavailable();
				const asked = current.replies.filter(
					(m) => m.from !== "customer",
				).length;
				const r = await replyRequest(
					client,
					crmRow.order_ref,
					ref,
					parsed.data.message,
					hash(
						`reply:${crmRow.order_ref}:${ref}:${asked}:${parsed.data.message}`,
					),
				);
				if (r.kind === "later") throw unavailable();
				if (r.kind === "refused") throw refused("reply", r.error);
				return crmCase(client, crmRow);
			}
			return customerReply(dir, ref, access.scope, input);
		},
		async recover(orderRef: string, idempotencyKey: string) {
			const { scope, order } = await authorizeOrder(orderRef);
			if (!/^[a-zA-Z0-9_-]{16,100}$/.test(idempotencyKey))
				throw new CommerceError("INVALID_INPUT");
			const keyHash = hash(orderRef + ":" + idempotencyKey);
			const crmRow = withDb(
				(db) =>
					db
						.prepare("SELECT * FROM support_crm WHERE scope=? AND key_hash=?")
						.get(scope, keyHash) as CrmRow | undefined,
			);
			if (crmRow) {
				const client = crmClient(order);
				return client
					? crmCase(client, crmRow)
					: (JSON.parse(crmRow.payload) as ServiceRequest);
			}
			return withDb((db) => {
				const row = db
					.prepare(
						"SELECT payload FROM support_requests WHERE scope=? AND key_hash=?",
					)
					.get(scope, keyHash) as { payload: string } | undefined;
				if (!row) throw new CommerceError("NOT_FOUND", 404);
				return JSON.parse(row.payload) as ServiceRequest;
			});
		},
		async upload(orderRef: string, mime: string, bytes: Buffer) {
			const { scope, order } = await authorizeOrder(orderRef);
			const client = crmClient(order);
			if (bytes.length > maxBytes)
				throw new CommerceError("ATTACHMENT_TOO_LARGE", 413);
			const format = bytes
				.subarray(0, 8)
				.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
				? "png"
				: bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
					? "jpeg"
					: bytes.toString("ascii", 0, 4) === "RIFF" &&
							bytes.toString("ascii", 8, 12) === "WEBP"
						? "webp"
						: null;
			if (!format || mime !== `image/${format}`)
				throw new CommerceError("INVALID_ATTACHMENT");
			let output: Buffer;
			try {
				const image = sharp(bytes, {
						limitInputPixels: 20000000,
						failOn: "warning",
					}),
					meta = await image.metadata();
				if (meta.format !== format || (meta.pages ?? 1) > 1)
					throw new Error("INVALID_IMAGE");
				output = await image
					.rotate()
					.resize({
						width: 2000,
						height: 2000,
						fit: "inside",
						withoutEnlargement: true,
					})
					.webp({ quality: 85 })
					.toBuffer();
				if (output.length > maxBytes) throw new Error("OUTPUT_TOO_LARGE");
			} catch {
				throw new CommerceError("INVALID_ATTACHMENT");
			}
			const ref = randomUUID(),
				file = join(files, ref + ".webp");
			const limited = (db: Database.Database) => {
				const count = db
					.prepare(
						"SELECT count(*) n FROM support_attachments WHERE scope=? AND orderRef=? AND requestRef IS NULL AND createdAt>?",
					)
					.get(scope, orderRef, Date.now() - 86400000) as { n: number };
				const daily = db
					.prepare(
						"SELECT count(*) n FROM support_attachments WHERE scope=? AND createdAt>?",
					)
					.get(scope, Date.now() - 86400000) as { n: number };
				return count.n >= 3 || daily.n >= 20;
			};
			// CRM order: the same WebP goes to the CRM (private photo, Task 195) before it is kept here; the limits are
			// checked first so a refused photo never reaches the CRM.
			let crmFileId: string | null = null;
			if (client) {
				if (withDb(limited)) throw new CommerceError("ATTACHMENT_LIMIT", 429);
				const r = await uploadRequestFile(client, new Uint8Array(output), ref);
				if (r.kind === "later") throw unavailable();
				if (r.kind === "refused") throw refused("photo", r.error);
				crmFileId = r.data.fileId;
			}
			await writeFile(file, output, { flag: "wx", mode: 0o600 });
			try {
				return withDb((db) =>
					db
						.transaction(() => {
							if (limited(db)) throw new CommerceError("ATTACHMENT_LIMIT", 429);
							if (crm)
								db.prepare(
									"INSERT INTO support_attachments(ref,scope,orderRef,requestRef,bytes,createdAt,crmFileId) VALUES(?,?,?,?,?,?,?)",
								).run(
									ref,
									scope,
									orderRef,
									null,
									output.length,
									Date.now(),
									crmFileId,
								);
							else
								db.prepare(
									"INSERT INTO support_attachments(ref,scope,orderRef,requestRef,bytes,createdAt) VALUES(?,?,?,?,?,?)",
								).run(ref, scope, orderRef, null, output.length, Date.now());
							return publicAttachment({
								ref,
								scope,
								orderRef,
								requestRef: null,
								bytes: output.length,
								createdAt: Date.now(),
							});
						})
						.immediate(),
				);
			} catch (e) {
				await unlink(file).catch(() => {});
				throw e;
			}
		},
		async file(ref: string) {
			const row = await authorizedFile(ref);
			return {
				mime: "image/webp" as const,
				bytes: await readFile(join(files, row.ref + ".webp")),
			};
		},
		async removeUpload(orderRef: string, ref: string) {
			const row = await authorizedFile(ref);
			if (row.orderRef !== orderRef) throw new CommerceError("NOT_FOUND", 404);
			if (row.requestRef) throw new CommerceError("ATTACHMENT_LOCKED", 409);
			withDb((db) => {
				const removed = db
					.prepare(
						"DELETE FROM support_attachments WHERE ref=? AND requestRef IS NULL",
					)
					.run(ref);
				if (removed.changes !== 1)
					throw new CommerceError("ATTACHMENT_LOCKED", 409);
			});
			await unlink(join(files, ref + ".webp")).catch((e) => {
				if (e.code !== "ENOENT") throw e;
			});
			return { removed: true };
		},
	};
}
