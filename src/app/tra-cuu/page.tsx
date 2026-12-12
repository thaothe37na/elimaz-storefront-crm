import { OrderLookup } from "../../components/OrderLookup";
import { customerAuthAvailable } from "../../server/auth/config";
export const metadata = {
	title: "Tra cứu đơn hàng",
	robots: { index: false, follow: false },
	referrer: "no-referrer" as const,
};
export default function Page() {
	return <OrderLookup accounts={customerAuthAvailable()} />;
}
