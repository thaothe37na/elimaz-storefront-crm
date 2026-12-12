import { money } from "../../features/format/money";

/**
 * The lab's price: sale price in red with the list price struck through, or the one price. A model with no price yet
 * in the CRM (0 ₫) reads "Chưa mở bán" everywhere a price is shown (owner 04/11: shown, never sold at 0 ₫).
 */
export function Price({ price, sale }: { price: number; sale?: number }) {
	if (price <= 0) return <span className="muted">Chưa mở bán</span>;
	return sale !== undefined && sale < price ? (
		<>
			<span className="money sale">{money(sale)}</span>{" "}
			<s className="was">{money(price)}</s>
		</>
	) : (
		<span className="money">{money(price)}</span>
	);
}
