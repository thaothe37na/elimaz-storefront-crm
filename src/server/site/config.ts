import { z } from "zod";
import { support } from "../../features/content/config";
import type { CrmSiteInfo } from "../crm/site-info";

/**
 * Public business, legal and social details shown in the footer and policy pages.
 * Every value comes from the company via environment variables; nothing is invented in code, except the social
 * pages the owner gave on 2026-10-23 (env still overrides them).
 * Unset values are shown as "đang cập nhật" on staging and must be filled before live.
 */
const optional = z
	.string()
	.trim()
	.transform((v) => v || undefined)
	.optional();
const url = z
	.string()
	.trim()
	.transform((v) => v || undefined)
	.pipe(z.url().startsWith("https://").optional())
	.optional();
/** Bộ Công Thương notification record for elimaz.com.vn (HKD Hoàng Thị Lan Phương), approved 19/11/2026. */
export const MOIT_RECORD_URL =
	"https://online.gov.vn/nen-tang/8658aa0e-f062-4e26-872b-167e1a07e388";
const schema = z.object({
	SITE_COMPANY_NAME: optional,
	SITE_TAX_CODE: optional,
	SITE_REGISTRATION_DATE: optional,
	SITE_REGISTRATION_PLACE: optional,
	SITE_ADDRESS: optional,
	SITE_EMAIL: z
		.string()
		.trim()
		.transform((v) => v || undefined)
		.pipe(z.email().optional())
		.optional(),
	SITE_LEGAL_REPRESENTATIVE: optional,
	// "ho-kinh-doanh" (owner 07/11/2026: the website is run by a household business): the footer then reads like the
	// household licence, "Giấy phép ĐKHKD số … do … · Cấp ngày … · Website chịu trách nhiệm bởi … · Chủ hộ kinh doanh …".
	SITE_BUSINESS_TYPE: optional,
	SITE_HOTLINE: optional,
	// Badge links only to the official notification record on online.gov.vn. Built in since the approval (19/11/2026);
	// env still overrides it.
	SITE_MOIT_URL: url.refine(
		(v) => !v || /^https:\/\/(www\.)?online\.gov\.vn\//.test(v),
		"SITE_MOIT_URL must point to online.gov.vn",
	),
	SITE_FACEBOOK_URL: url,
	SITE_INSTAGRAM_URL: url,
	SITE_TIKTOK_URL: url,
	SITE_FREE_SHIP_THRESHOLD: z.coerce.number().int().positive().optional(),
	DEPLOYMENT_STAGE: z.string().optional(),
});
export type SiteConfig = {
	business: {
		name?: string;
		taxCode?: string;
		registrationDate?: string;
		registrationPlace?: string;
		address?: string;
		email?: string;
		legalRepresentative?: string;
		household: boolean;
		hotline?: string;
	};
	/** Set by the shop in the CRM: what it left empty is not shown at all, instead of "đang cập nhật". */
	hideMissing: boolean;
	support: { zalo: string; label: string; hours: string };
	moitUrl?: string;
	social: { label: string; href: string }[];
	freeShipThreshold?: number;
	staging: boolean;
};
export function siteConfig(
	env: Record<string, string | undefined> = process.env,
): SiteConfig {
	// Field by field: one malformed value hides only that value, never the rest.
	const v = Object.fromEntries(
		Object.entries(schema.shape).map(([key, field]) => {
			const result = field.safeParse(env[key] || undefined);
			return [key, result.success ? result.data : undefined];
		}),
	) as z.infer<typeof schema>;
	const staging = (v.DEPLOYMENT_STAGE ?? "staging") !== "live";
	return {
		business: {
			name: v.SITE_COMPANY_NAME,
			taxCode: v.SITE_TAX_CODE,
			registrationDate: v.SITE_REGISTRATION_DATE,
			registrationPlace: v.SITE_REGISTRATION_PLACE,
			address: v.SITE_ADDRESS,
			email: v.SITE_EMAIL,
			legalRepresentative: v.SITE_LEGAL_REPRESENTATIVE,
			household: v.SITE_BUSINESS_TYPE === "ho-kinh-doanh",
			hotline: v.SITE_HOTLINE,
		},
		hideMissing: false,
		support,
		moitUrl: v.SITE_MOIT_URL ?? MOIT_RECORD_URL,
		social: [
			[
				"Facebook",
				v.SITE_FACEBOOK_URL ?? "https://www.facebook.com/ElimazFashion/",
			],
			["Instagram", v.SITE_INSTAGRAM_URL],
			["TikTok", v.SITE_TIKTOK_URL ?? "https://www.tiktok.com/@elimaz.vn"],
		].flatMap(([label, href]) => (href ? [{ label: label!, href }] : [])),
		// Must equal the threshold the server quote applies; no default, so the cart never
		// promises free shipping that checkout would then charge.
		freeShipThreshold: v.SITE_FREE_SHIP_THRESHOLD,
		staging,
	};
}

const text = (v: unknown) =>
	(typeof v === "string" ? v.trim() : "") || undefined;
const httpsUrl = (v: unknown) => {
	const r = url.safeParse(text(v));
	return r.success ? r.data : undefined;
};
/**
 * The CRM's website settings (plan WS-4) over the env values. Nothing filled in there yet (or no answer so far) → the
 * env values stay. Once the shop has filled any field, the CRM decides all of them and an empty one is hidden, as the
 * settings screen says; only the Zalo link and the support hours keep their built-in value, because every "Nhắn Zalo"
 * button of the site needs them.
 */
export function siteFromCrm(
	base: SiteConfig,
	info: CrmSiteInfo | null,
): SiteConfig {
	if (!info) return base;
	const { household, ...fields } = info;
	if (!Object.values(fields).some(text)) return base;
	const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.registeredOn ?? "");
	const email = z.email().safeParse(text(info.email));
	const moit = httpsUrl(info.moitUrl);
	return {
		...base,
		hideMissing: true,
		business: {
			name: text(info.businessName),
			taxCode: text(info.taxCode),
			registrationDate: day ? `${day[3]}/${day[2]}/${day[1]}` : undefined,
			registrationPlace: text(info.registeredAt),
			address: text(info.address),
			email: email.success ? email.data : undefined,
			legalRepresentative: text(info.representative),
			household,
			hotline: text(info.hotline),
		},
		support: {
			...base.support,
			zalo: httpsUrl(info.zaloUrl) ?? base.support.zalo,
			hours: text(info.supportHours) ?? base.support.hours,
		},
		moitUrl:
			moit && /^https:\/\/(www\.)?online\.gov\.vn\//.test(moit)
				? moit
				: undefined,
		social: [
			["Facebook", httpsUrl(info.facebookUrl)],
			["Instagram", httpsUrl(info.instagramUrl)],
			["TikTok", httpsUrl(info.tiktokUrl)],
		].flatMap(([label, href]) => (href ? [{ label: label!, href }] : [])),
	};
}
