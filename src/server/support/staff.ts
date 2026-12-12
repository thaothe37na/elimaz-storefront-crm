import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import type { ServiceRequest } from "../../features/support/contracts";
import { CommerceError } from "../commerce/service";

// Staff workflow for service requests (Task 7 / spec 07 S09): the website records decisions and replies;
// the actual cancellation, exchange order or refund is done by staff in the CRM.
type State = ServiceRequest["state"];
const next: Record<State, State[]> = {
	RECEIVED: ["IN_REVIEW", "NEEDS_INFO", "CONFIRMED", "RESOLVED", "REJECTED"],
	IN_REVIEW: ["NEEDS_INFO", "CONFIRMED", "RESOLVED", "REJECTED"],
	NEEDS_INFO: ["IN_REVIEW", "REJECTED"],
	CONFIRMED: ["ITEMS_RECEIVED", "REJECTED"],
	ITEMS_RECEIVED: ["RESOLVED", "REJECTED"],
	RESOLVED: [],
	REJECTED: [],
	CANCELLED: [],
};
export const staffActionInput = z.strictObject({
	ref: z.string().min(1).max(80),
	state: z
		.enum([
			"IN_REVIEW",
			"NEEDS_INFO",
			"CONFIRMED",
			"ITEMS_RECEIVED",
			"RESOLVED",
			"REJECTED",
		])
		.optional(),
	message: z.string().trim().min(5).max(1000).optional(),
	shipBack: z
		.strictObject({
			address: z.string().trim().min(10).max(300),
			packageCode: z.string().trim().min(3).max(40),
			deadline: z.iso.datetime(),
		})
		.optional(),
	outcome: z
		.strictObject({
			trackingCode: z.string().trim().max(60).optional(),
			reason: z.string().trim().max(500).optional(),
		})
		.optional(),
});

function open(dataDir: string) {
	const file = join(
		resolve(/*turbopackIgnore: true*/ dataDir),
		"commerce.sqlite",
	);
	if (!existsSync(file)) return null;
	const db = new Database(file, { timeout: 5000 });
	const has = db
		.prepare("SELECT 1 FROM sqlite_master WHERE name='support_requests'")
		.get();
	if (!has) {
		db.close();
		return null;
	}
	return db;
}

export function listCases(dataDir: string, limit = 200) {
	const db = open(dataDir);
	if (!db) return [];
	try {
		return (
			db
				.prepare(
					"SELECT payload FROM support_requests ORDER BY created_at DESC LIMIT ?",
				)
				.all(limit) as {
				payload: string;
			}[]
		).map((r) => JSON.parse(r.payload) as ServiceRequest);
	} finally {
		db.close();
	}
}

function update(
	dataDir: string,
	ref: string,
	fn: (r: ServiceRequest) => ServiceRequest,
) {
	const db = open(dataDir);
	if (!db) throw new CommerceError("NOT_FOUND", 404);
	try {
		return db
			.transaction(() => {
				const row = db
					.prepare("SELECT payload FROM support_requests WHERE ref=?")
					.get(ref) as { payload: string } | undefined;
				if (!row) throw new CommerceError("NOT_FOUND", 404);
				const result = fn(JSON.parse(row.payload) as ServiceRequest);
				db.prepare("UPDATE support_requests SET payload=? WHERE ref=?").run(
					JSON.stringify(result),
					ref,
				);
				return result;
			})
			.immediate();
	} finally {
		db.close();
	}
}

export function staffAction(dataDir: string, input: unknown) {
	const parsed = staffActionInput.safeParse(input);
	if (!parsed.success || (!parsed.data.state && !parsed.data.message))
		throw new CommerceError("INVALID_INPUT");
	const a = parsed.data;
	return update(dataDir, a.ref, (r) => {
		const now = new Date().toISOString();
		const out: ServiceRequest = { ...r, updatedAt: now };
		if (a.state) {
			if (!next[r.state].includes(a.state))
				throw new CommerceError("INVALID_TRANSITION", 409);
			if (a.state === "CONFIRMED" && (r.type !== "EXCHANGE" || !a.shipBack))
				throw new CommerceError("INVALID_INPUT");
			if (a.state === "REJECTED" && !a.outcome?.reason)
				throw new CommerceError("INVALID_INPUT");
			if (a.state === "NEEDS_INFO" && !a.message)
				throw new CommerceError("INVALID_INPUT");
			out.state = a.state;
			if (a.shipBack) out.shipBack = a.shipBack;
			if (a.outcome) out.outcome = a.outcome;
		} else if (["RESOLVED", "REJECTED", "CANCELLED"].includes(r.state))
			throw new CommerceError("CASE_CLOSED", 409);
		if (a.message)
			out.replies = [
				...r.replies,
				{
					ref: randomUUID(),
					message: a.message,
					createdAt: now,
					from: "staff",
				},
			];
		return out;
	});
}

// Customer adds information while staff asked for it; the case returns to review.
export const customerReplyInput = z.strictObject({
	message: z.string().trim().min(5).max(1000),
});
export function customerReply(
	dataDir: string,
	ref: string,
	scope: string,
	input: unknown,
) {
	const parsed = customerReplyInput.safeParse(input);
	if (!parsed.success) throw new CommerceError("INVALID_INPUT");
	const db = open(dataDir);
	if (!db) throw new CommerceError("NOT_FOUND", 404);
	try {
		const owner = db
			.prepare("SELECT scope FROM support_requests WHERE ref=?")
			.get(ref) as { scope: string } | undefined;
		if (!owner || owner.scope !== scope)
			throw new CommerceError("NOT_FOUND", 404);
	} finally {
		db.close();
	}
	return update(dataDir, ref, (r) => {
		if (r.state !== "NEEDS_INFO") throw new CommerceError("NOT_ELIGIBLE", 409);
		const now = new Date().toISOString();
		return {
			...r,
			state: "IN_REVIEW",
			updatedAt: now,
			replies: [
				...r.replies,
				{
					ref: randomUUID(),
					message: parsed.data.message,
					createdAt: now,
					from: "customer",
				},
			],
		};
	});
}
