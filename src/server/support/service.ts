import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import sharp from "sharp";
import {
	type ExchangeEligibility,
	requestInput,
	type ServiceRequest,
} from "../../features/support/contracts";
import { CommerceError } from "../commerce/service";
import { customerReply } from "./staff";

type OrderEvidence = {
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
export function createSupport({
	dataDir,
	authorizeOrder,
	exchangeDays = exchangeWindowDays(),
}: {
	dataDir: string;
	authorizeOrder: (orderRef: string) => Promise<Access>;
	exchangeDays?: number;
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
				`CREATE TABLE IF NOT EXISTS support_requests(ref TEXT PRIMARY KEY,scope TEXT NOT NULL,order_ref TEXT NOT NULL,key_hash TEXT NOT NULL,fingerprint TEXT NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload)),created_at INTEGER NOT NULL,UNIQUE(scope,key_hash));CREATE INDEX IF NOT EXISTS support_order_scope ON support_requests(scope,order_ref,created_at);CREATE TABLE IF NOT EXISTS support_attachments(ref TEXT PRIMARY KEY,scope TEXT NOT NULL,orderRef TEXT NOT NULL,requestRef TEXT,bytes INTEGER NOT NULL,createdAt INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS support_upload_scope ON support_attachments(scope,orderRef,createdAt);`,
			);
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
		const row = withDb(
			(db) =>
				db
					.prepare(
						"SELECT scope,order_ref,payload FROM support_requests WHERE ref=?",
					)
					.get(ref) as
					| { scope: string; order_ref: string; payload: string }
					| undefined,
		);
		if (!row) throw new CommerceError("NOT_FOUND", 404);
		const access = await authorizeOrder(row.order_ref);
		if (row.scope !== access.scope) throw new CommerceError("NOT_FOUND", 404);
		return { row, access };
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
	return {
		async create(orderRef: string, input: unknown) {
			const parsed = requestInput.safeParse(input);
			if (!parsed.success) throw new CommerceError("INVALID_INPUT");
			const { idempotencyKey, ...body } = parsed.data,
				{ scope, order } = await authorizeOrder(orderRef),
				keyHash = hash(orderRef + ":" + idempotencyKey),
				fingerprint = hash(JSON.stringify(body));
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
						if (
							new Set(body.items.map((x) => x.variantId)).size !==
								body.items.length ||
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
							(![
								"CHANGED_MIND",
								"DUPLICATE",
								"ADDRESS_CHANGE",
								"OTHER",
							].includes(body.reason) ||
								body.items.length)
						)
							throw new CommerceError("INVALID_INPUT");
						if (
							body.type === "CANCEL" &&
							![
								"AwaitingConfirmation",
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
								!["SIZE", "QUALITY", "WRONG_ITEM", "OTHER"].includes(
									body.reason,
								) ||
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
			const { scope } = await authorizeOrder(orderRef);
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
			const { row } = await authorizedCase(ref);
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
			const { row } = await authorizedCase(ref);
			return JSON.parse(row.payload) as ServiceRequest;
		},
		/** Customer answers a "Cần bổ sung thông tin" request; staff see it in the operator area. */
		async reply(ref: string, input: unknown) {
			const { access } = await authorizedCase(ref);
			return customerReply(dir, ref, access.scope, input);
		},
		async recover(orderRef: string, idempotencyKey: string) {
			const { scope } = await authorizeOrder(orderRef);
			if (!/^[a-zA-Z0-9_-]{16,100}$/.test(idempotencyKey))
				throw new CommerceError("INVALID_INPUT");
			return withDb((db) => {
				const row = db
					.prepare(
						"SELECT payload FROM support_requests WHERE scope=? AND key_hash=?",
					)
					.get(scope, hash(orderRef + ":" + idempotencyKey)) as
					| { payload: string }
					| undefined;
				if (!row) throw new CommerceError("NOT_FOUND", 404);
				return JSON.parse(row.payload) as ServiceRequest;
			});
		},
		async upload(orderRef: string, mime: string, bytes: Buffer) {
			const { scope } = await authorizeOrder(orderRef);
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
			await writeFile(file, output, { flag: "wx", mode: 0o600 });
			try {
				return withDb((db) =>
					db
						.transaction(() => {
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
							if (count.n >= 3 || daily.n >= 20)
								throw new CommerceError("ATTACHMENT_LIMIT", 429);
							db.prepare(
								"INSERT INTO support_attachments VALUES(?,?,?,?,?,?)",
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
