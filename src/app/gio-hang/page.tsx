import { CartContents } from "../../components/CartContents";
import { readCommerce } from "../../server/commerce/read";
import { siteConfig } from "../../server/site/config";
export const metadata = { title: "Giỏ hàng" };
export default function Page() {
	// Best sellers of the last 30 days that are in stock, for "Mua thêm để được miễn phí giao" under a cart below the
	// threshold (the cart picks those not already in it).
	let addOns: ReturnType<ReturnType<typeof readCommerce>["catalog"]>["items"] =
		[];
	try {
		addOns = readCommerce()
			.catalog({ size: 100 })
			.items.filter(
				(p) =>
					p.mediaStatus === "AVAILABLE" &&
					(p.soldRecently ?? 0) > 0 &&
					p.variants.some((v) => v.available > 0),
			)
			.sort((a, b) => (b.soldRecently ?? 0) - (a.soldRecently ?? 0))
			.slice(0, 12);
	} catch {
		/* suggestions are optional */
	}
	return (
		<div className="shell-container cart-page">
			<CartContents
				freeShipThreshold={siteConfig().freeShipThreshold}
				addOns={addOns}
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
