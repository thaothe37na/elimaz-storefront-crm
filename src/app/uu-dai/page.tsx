import { notFound } from "next/navigation";
import { OffersPage } from "../../components/OffersPage";
import { readCommerce } from "../../server/commerce/read";
import { promoFlags } from "../../server/promotions/source";
export const metadata = { title: "Ưu đãi" };
export const dynamic = "force-dynamic";
export default function Page() {
	// Nhanh flash price lists or admin campaigns (owner 04/11: "Flash sale 11.11" is made in the admin).
	const flags = promoFlags();
	if (!flags.flash && !flags.campaigns) notFound();
	// Catalog is newest first.
	const fallback = readCommerce()
		.catalog({ size: 100 })
		.items.filter((p) => p.mediaStatus === "AVAILABLE")
		.slice(0, 4);
	return (
		<OffersPage fallback={fallback} />
	);
}
