import type { CrmSiteInfo } from "../crm/site-info";
import { readCommerce } from "../commerce/read";
import { commerceMode } from "../crm/settings";
import { siteConfig, siteFromCrm } from "./config";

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
