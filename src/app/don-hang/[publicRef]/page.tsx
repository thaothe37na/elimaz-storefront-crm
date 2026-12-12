import { OrderDetails } from "../../../components/OrderDetails";
export const metadata = {
	title: "Chi tiết đơn hàng",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default async function Page({
	params,
}: {
	params: Promise<{ publicRef: string }>;
}) {
	return <OrderDetails publicRef={(await params).publicRef} />;
}
