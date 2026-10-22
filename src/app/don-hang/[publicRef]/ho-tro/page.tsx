import { SupportForm } from "../../../../components/SupportForm";
export const metadata = {
	title: "Yêu cầu hỗ trợ",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ publicRef: string }>;
	searchParams: Promise<{ loai?: string }>;
}) {
	const { loai } = await searchParams;
	return (
		<SupportForm
			orderRef={(await params).publicRef}
			initialType={loai === "huy" ? "CANCEL" : "QUESTION"}
		/>
	);
}
