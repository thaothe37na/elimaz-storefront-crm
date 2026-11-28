import { notFound } from "next/navigation";
import { FlashHoldPage } from "../../../../components/FlashHold";
import { crmSettings } from "../../../../server/crm/settings";
export const metadata = {
	title: "Hoàn tất đơn flash sale",
	robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
/** The flash sale hold page (Task 217): only this browser's own hold opens (flash/holds/{ref} per session). */
export default async function Page({
	params,
}: {
	params: Promise<{ ref: string }>;
}) {
	if (!crmSettings().flashSaleEnabled) notFound();
	const { ref } = await params;
	if (!/^WF-[0-9A-F]{20}$/.test(ref)) notFound();
	return <FlashHoldPage holdRef={ref} />;
}
