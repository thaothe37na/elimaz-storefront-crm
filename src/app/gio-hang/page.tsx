import { CartContents } from "../../components/CartContents";
import { siteConfig } from "../../server/site/config";
export const metadata = { title: "Giỏ hàng" };
export default function Page() {
	return (
		<div className="shell-container cart-page">
			<CartContents
				freeShipThreshold={siteConfig().freeShipThreshold}
				intro={
					<>
						<div className="page-heading">
							<p className="kicker">ELIMAZ · GIỎ HÀNG</p>
							<h1>Giỏ hàng</h1>
						</div>
						<nav className="cart-steps" aria-label="Các bước đặt hàng">
							<span aria-current="step">01 Giỏ hàng</span>
							<span>02 Thông tin</span>
							<span>03 Hoàn tất</span>
						</nav>
					</>
				}
			/>
		</div>
	);
}
