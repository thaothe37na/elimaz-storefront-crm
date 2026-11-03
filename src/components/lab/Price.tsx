import { money } from "../../features/format/money";

/** The lab's price: sale price in red with the list price struck through, or the one price. */
export function Price({ price, sale }: { price: number; sale?: number }) {
	return sale !== undefined && sale < price ? (
		<>
			<span className="money sale">{money(sale)}</span>{" "}
			<s className="was">{money(price)}</s>
		</>
	) : (
		<span className="money">{money(price)}</span>
	);
}
