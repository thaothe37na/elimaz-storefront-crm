import { PaymentLink } from "../../../components/PaymentLink";
// A link staff send a shopper. The token in the address is a secret: no analytics, no referrer, never in a log line.
export const metadata = {
	title: "Thanh toán đơn hàng",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default async function Page({
	params,
}: {
	params: Promise<{ token: string }>;
}) {
	return <PaymentLink token={(await params).token} />;
}
