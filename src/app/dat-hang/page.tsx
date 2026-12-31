import { cookies } from "next/headers";
import { Checkout } from "../../components/Checkout";
import {
	REF_COOKIE,
	affiliateSecret,
	readRef,
} from "../../server/affiliate/cookie";
import {
	affiliateClient,
	webAffiliateResolveCode,
} from "../../server/crm/affiliate";
import { bankQrNow } from "../../server/site/current";
import { siteConfig } from "../../server/site/config";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Đặt hàng",
	robots: { index: false, follow: false },
};
export default async function Page() {
	const freeShipThreshold = siteConfig().freeShipThreshold;
	const bankQr = bankQrNow();
	// AFFILIATE_ENABLED off: the page is exactly as before (no cookie read, no CRM call).
	const secret = affiliateSecret();
	if (!secret) 
		return <Checkout freeShipThreshold={freeShipThreshold} bankQr={bankQr} />;
	const ref = readRef((await cookies()).get(REF_COOKIE)?.value, secret);
	const client = ref ? affiliateClient() : null;
	const resolved =
		ref && client ? await webAffiliateResolveCode(client, ref.c) : null;
	return (
		<Checkout
			freeShipThreshold={freeShipThreshold}
			bankQr={bankQr}
			affiliate={{ by: resolved?.valid ? resolved.code : undefined }}
		/>
	);
}
