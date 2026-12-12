import { CartContents } from "../../components/CartContents";
import { catalogAll, readCommerce } from "../../server/commerce/read";
import { siteConfig } from "../../server/site/config";
export const metadata = { title: "Giỏ hàng" };
export default function Page() {
	// Best sellers of the last 30 days that are in stock, for "Mua thêm để được miễn phí giao" under a cart below the
	// threshold (the cart picks those not already in it).
	let addOns: ReturnType<ReturnType<typeof readCommerce>["catalog"]>["items"] =
		[];
	try {
		// Every product, all pages: a best seller older than the newest 100 is still suggested.
		addOns = catalogAll(readCommerce())
			.filter(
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
	// Lab cart heading: the three steps, then "Giỏ hàng".
	return (
		<div className="cart-page">
			<CartContents
				freeShipThreshold={siteConfig().freeShipThreshold}
				addOns={addOns}
				intro={
					<>
						<nav className="steps cart-steps" aria-label="Các bước đặt hàng">
							<b aria-current="step">01 Giỏ hàng</b>
							<span aria-hidden="true">›</span>
							<span>02 Thông tin</span>
							<span aria-hidden="true">›</span>
							<span>03 Hoàn tất</span>
						</nav>
						<div className="page-h">
							<span className="eyebrow">ELIMAZ · Giỏ hàng</span>
							<h1 className="h-disp">Giỏ hàng</h1>
						</div>
					</>
				}
			/>
		</div>
	);
}
