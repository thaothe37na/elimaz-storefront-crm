import { notFound } from "next/navigation";
import { FlashSalePage } from "../../components/FlashSale";
import { crmSettings } from "../../server/crm/settings";
export const metadata = {
	title: "Flash sale",
	description:
		"Flash sale tại ELIMAZ: giá flash có số suất, mỗi khách giới hạn suất mỗi món, mua ngay không qua giỏ.",
	alternates: { canonical: "/flash-sale" },
};
export const dynamic = "force-dynamic";
/** "Xem tất cả" of the home flash block (Task 217, behaviour 7): every piece of the sale, no filters. */
export default function Page() {
	if (!crmSettings().flashSaleEnabled) notFound();
	return <FlashSalePage />;
}
