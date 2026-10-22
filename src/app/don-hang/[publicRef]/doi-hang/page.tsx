import { ExchangeForm } from "../../../../components/ExchangeForm";
export const metadata = {
	title: "Yêu cầu đổi hàng",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default async function Page({
	params,
}: {
	params: Promise<{ publicRef: string }>;
}) {
	return <ExchangeForm orderRef={(await params).publicRef} />;
}
