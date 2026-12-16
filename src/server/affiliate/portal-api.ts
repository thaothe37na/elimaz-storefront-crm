// What the CTV forms may ask the server to do (POST /api/affiliate/portal/<op>). The account id is the verified
// customer's, set here; the browser only sends the form fields and an Idempotency-Key.
import { z } from "zod";
import { linkPath, ownHosts } from "../../features/affiliate/portal";
import { affiliatePortal } from "../crm/affiliate";
import type { CrmClient, CrmResult } from "../crm/client";

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const key = z.string().regex(KEY);
const digits = (n: number) => z.string().regex(new RegExp(`^[0-9]{${n}}$`));
const schemas = {
	apply: z.strictObject({
		key,
		fullName: z.string().trim().min(2).max(120),
		phone: z.string().trim().min(8).max(20),
		email: z.string().trim().max(200).optional(),
		channels: z.string().trim().max(1000).optional(),
		termsId: z.uuid(),
	}),
	"accept-terms": z.strictObject({ key, termsId: z.uuid() }),
	"create-link": z.strictObject({
		key,
		input: z.string().max(600),
		label: z.string().trim().max(80).optional(),
	}),
	"archive-link": z.strictObject({ key, id: z.uuid() }),
	"payout-profile": z.strictObject({
		key,
		idNumber: digits(12),
		taxCode: z
			.string()
			.regex(/^([0-9]{10}|[0-9]{13})?$/)
			.optional(),
		bankBin: digits(6),
		bankName: z.string().trim().min(1).max(120),
		bankAccount: z.string().regex(/^[0-9]{6,20}$/),
		accountHolder: z.string().trim().min(1).max(120),
		taxCommitment: z.boolean().optional(),
	}),
} as const;
export type PortalOp = keyof typeof schemas;
export const isPortalOp = (v: string): v is PortalOp => v in schemas;

export type PortalAnswer =
	| { status: 200; body: { ok: true; data?: unknown } }
	| { status: number; body: { ok: false; error: string } };
const bad = (error: string, status = 400): PortalAnswer => ({
	status,
	body: { ok: false, error },
});
const fromCrm = (r: CrmResult<unknown>): PortalAnswer =>
	r.ok
		? { status: 200, body: { ok: true, data: r.data } }
		: r.kind === "final"
			? bad(r.error, r.status)
			: bad("crm_unavailable", 503);

export async function runPortalOp(
	client: CrmClient,
	accountId: string,
	op: PortalOp,
	input: unknown,
	origin: string,
): Promise<PortalAnswer> {
	if (!/^[A-Za-z0-9_-]{1,64}$/.test(accountId)) return bad("invalid_account");
	const parsed = schemas[op].safeParse(input);
	if (!parsed.success) return bad("invalid_input");
	const p = affiliatePortal(client, accountId);
	const b = parsed.data as Record<string, unknown> & { key: string };
	switch (op) {
		case "apply":
			return fromCrm(
				await p.apply(b.key, {
					fullName: b.fullName as string,
					phone: b.phone as string,
					termsId: b.termsId as string,
					...(b.email ? { email: b.email as string } : {}),
					...(b.channels ? { channels: b.channels as string } : {}),
				}),
			);
		case "accept-terms":
			return fromCrm(await p.acceptTerms(b.key, b.termsId as string));
		case "create-link": {
			const path = linkPath(b.input as string, ownHosts(origin));
			if (!path) return bad("link_not_ours", 422);
			return fromCrm(
				await p.createLink(b.key, {
					landingPath: path,
					...(b.label ? { label: b.label as string } : {}),
				}),
			);
		}
		case "archive-link":
			return fromCrm(await p.archiveLink(b.key, b.id as string));
		case "payout-profile": {
			const { key: k, ...profile } = b;
			return fromCrm(
				await p.putPayoutProfile(
					k,
					Object.fromEntries(
						Object.entries(profile).filter(
							([, v]) => v !== undefined && v !== "",
						),
					) as never,
				),
			);
		}
	}
}
