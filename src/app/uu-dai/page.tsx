import { notFound } from "next/navigation";
import { OffersPage } from "../../components/OffersPage";
import { editorialSort, NEW_ARRIVALS } from "../../features/catalog/editorial";
import { readCommerce } from "../../server/commerce/read";
import { promoFlags } from "../../server/promotions/source";
export const metadata = { title: "Ưu đãi" };
export const dynamic = "force-dynamic";
export default function Page() {
	if (!promoFlags().flash) notFound();
	const fallback = editorialSort(
		readCommerce().catalog({ size: 100 }).items,
		NEW_ARRIVALS,
	)
		.filter((p) => p.mediaStatus === "AVAILABLE")
		.slice(0, 4);
	return (
		<div className="shell-container">
			<OffersPage fallback={fallback} />
		</div>
	);
}
