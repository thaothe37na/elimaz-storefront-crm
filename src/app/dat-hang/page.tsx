import { Checkout } from "../../components/Checkout";
export const metadata = {
	title: "Đặt hàng",
	robots: { index: false, follow: false },
};
export default function Page() {
	return <Checkout />;
}
