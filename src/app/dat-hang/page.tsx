import { Checkout } from "../../components/Checkout";
import { siteConfig } from "../../server/site/config";
export const metadata = {
	title: "Đặt hàng",
	robots: { index: false, follow: false },
};
export default function Page() {
	return <Checkout freeShipThreshold={siteConfig().freeShipThreshold} />;
}
