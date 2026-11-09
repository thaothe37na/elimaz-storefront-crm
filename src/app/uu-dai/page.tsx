import { notFound } from "next/navigation";
import { OffersPage } from "../../components/OffersPage";
import { readCommerce } from "../../server/commerce/read";
import { promoFlags } from "../../server/promotions/source";
export const metadata = {
	title: "Ưu đãi thời trang công sở nữ",
	description:
		"Ưu đãi đang có tại ELIMAZ: flash sale và chương trình giảm giá sơ mi, quần, chân váy, set bộ công sở nữ.",
	alternates: { canonical: "/uu-dai" },
};
export const dynamic = "force-dynamic";
export default function Page() {
	// Nhanh flash price lists or admin campaigns (owner 04/11: "Flash sale 11.11" is made in the admin).
	const flags = promoFlags();
	if (!flags.flash && !flags.campaigns) notFound();
	// Catalog is newest first. first page on purpose: the 4 newest models are the fallback.
	const fallback = readCommerce()
		.catalog({ size: 100 })
		.items.filter((p) => p.mediaStatus === "AVAILABLE")
		.slice(0, 4);
	return <OffersPage fallback={fallback} />;
}
