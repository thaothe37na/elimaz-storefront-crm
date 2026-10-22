import { Suspense } from "react";
import { CheckoutResult } from "../../components/CheckoutResult";
export const metadata = {
	title: "Kết quả đặt hàng",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default function Page() {
	return (
		<Suspense fallback={<p role="status">Đang kiểm tra đơn hàng…</p>}>
			<CheckoutResult />
		</Suspense>
	);
}
