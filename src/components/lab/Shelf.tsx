import type { PublicProduct } from "../../features/commerce/contracts";
import { ProductCard } from "../ProductCard";
import Link from "../SmartLink";
import { Icon } from "./Icon";

/** A row of cards; a short row ends with a tile to the whole list instead of an empty column (lab fillTile). */
export function Shelf({
	items,
	href,
	label,
}: {
	items: PublicProduct[];
	href: string;
	label: string;
}) {
	return (
		<div className="grid product-grid">
			{items.map((p) => (
				<ProductCard key={p.id} product={p} />
			))}
			{items.length < 4 && (
				<Link href={href} className="filltile">
					<span>{label}</span>
					<Icon name="arrow" />
				</Link>
			)}
		</div>
	);
}
