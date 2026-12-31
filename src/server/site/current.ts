import type { CrmSiteInfo } from "../crm/site-info";
import { readCommerce } from "../commerce/read";
import { commerceMode } from "../crm/settings";
import { siteConfig, siteFromCrm } from "./config";

/** Bank transfer by QR as the shop set it in the CRM: how long an order is held for it, or null (cash only). */
export function bankQrOption(info: CrmSiteInfo | null) {
	return info?.payment?.bankQrEnabled
		? { minutes: info.payment.expiresMinutes }
		: null;
}
export type BankQrOption = ReturnType<typeof bankQrOption>;
/** The shop's switch now; no answer from the CRM yet: cash on delivery only. */
export function bankQrNow(): BankQrOption {
	if (commerceMode() !== "crm") return null;
	try {
		return bankQrOption(readCommerce().siteInfo());
	} catch {
		return null;
	}
}

/** The shop's details to show now: the CRM's website settings once the shop filled any in, else the SITE_* env values. */
export function currentSite() {
	const base = siteConfig();
	if (commerceMode() !== "crm") return base;
	let info: CrmSiteInfo | null = null;
	try {
		info = readCommerce().siteInfo();
	} catch {
		/* CRM connection not set up: the env values. */
	}
	return siteFromCrm(base, info);
}
