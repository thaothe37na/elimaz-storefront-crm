// CRM connection settings for the storefront server (Task 210, M5-27; moved here from site/config.ts in Task 211).
// SERVER ONLY: holds CRM_SERVICE_KEY.
/** Where the shop data comes from (QĐ26: "crm" only from opening night, with the owner's own OK). */
export type CommerceSourceName = "crm" | "fixture";
export type CrmSettings = {
	commerceSource: CommerceSourceName;
	/** QĐ2: flash sale on the website; off by default and only with the CRM as source. */
	flashSaleEnabled: boolean;
	/** Present only when commerceSource is "crm" and both values are valid. */
	crm?: { apiUrl: string; serviceKey: string };
	/** Why the CRM settings are unusable (never contains a value). Empty when fine. */
	problems: string[];
};
const SOURCES: readonly CommerceSourceName[] = ["crm", "fixture"];
const flagOn = (v: string | undefined) => v === "1" || v === "true";

/**
 * CRM connection (Task 210, M5-27). SERVER ONLY: unlike siteConfig() (whose type the footer uses in the browser),
 * the result holds CRM_SERVICE_KEY, so it must never be passed to a client component, logged or put in a response.
 * COMMERCE_SOURCE is "crm" or "fixture" (Task 222: the old POS adapter is gone). Unset → fixture; anything else is
 * reported in `problems` and also reads as fixture, which createCommerce refuses on a live deployment or a public
 * origin (FIXTURE_NOT_ALLOWED): a wrong value takes the shop offline, it never shows test products. COMMERCE_MODE is
 * no longer read.
 */
export function crmSettings(
	env: Record<string, string | undefined> = process.env,
): CrmSettings {
	const raw = env.COMMERCE_SOURCE?.trim().toLowerCase();
	const problems: string[] = [];
	let commerceSource: CommerceSourceName = "fixture";
	if (raw && SOURCES.includes(raw as CommerceSourceName))
		commerceSource = raw as CommerceSourceName;
	else if (raw) problems.push("COMMERCE_SOURCE is not crm or fixture");
	let crm: CrmSettings["crm"];
	if (commerceSource === "crm") {
		const live = env.DEPLOYMENT_STAGE === "live";
		const apiUrl = env.CRM_API_URL?.trim().replace(/\/+$/, "");
		const serviceKey = env.CRM_SERVICE_KEY?.trim();
		let urlOk = false;
		try {
			const u = new URL(apiUrl ?? "");
			urlOk =
				(u.protocol === "https:" || (!live && u.protocol === "http:")) &&
				!u.username &&
				!u.password &&
				!u.search &&
				!u.hash;
		} catch {}
		if (!urlOk)
			problems.push(
				live
					? "CRM_API_URL must be an https:// URL"
					: "CRM_API_URL must be an http(s):// URL",
			);
		// ADR-18, identity.SplitServiceKey: "ek_" + 12-char prefix + "_" + 52-char secret, base32 lower case.
		const keyOk =
			!!serviceKey && /^ek_[a-z2-7]{12}_[a-z2-7]{52}$/.test(serviceKey);
		if (!keyOk) problems.push("CRM_SERVICE_KEY is missing or not an ek_… key");
		if (urlOk && keyOk) crm = { apiUrl: apiUrl!, serviceKey: serviceKey! };
	}
	return {
		commerceSource,
		flashSaleEnabled:
			commerceSource === "crm" && flagOn(env.FLASH_SALE_ENABLED?.trim()),
		crm,
		problems,
	};
}

/** The mode createCommerce opens (Task 211, Task 222): COMMERCE_SOURCE, "crm" or "fixture" (the default). */
export function commerceMode(
	env: Record<string, string | undefined> = process.env,
): CommerceSourceName {
	return crmSettings(env).commerceSource;
}
