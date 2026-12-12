import type { PublicProduct } from "../../features/commerce/contracts";
import { ProductCard } from "../ProductCard";
import Link from "../SmartLink";
import { Icon } from "./Icon";

/** A row of cards; a short row ends with a tile to the whole list instead of an empty column (lab fillTile). */
export function Shelf({
	items,
	href,
	label,
	priority = 0,
}: {
	items: PublicProduct[];
	href: string;
	label: string;
	/** How many of the first photos load first (the first shelf on a page holds its largest paint). */
	priority?: number;
}) {
	return (
		<div className="grid product-grid rows-1">
			{items.map((p, i) => (
				<ProductCard key={p.id} product={p} priority={i < priority} />
			))}
			{items.length < 6 && (
				<Link href={href} className="filltile">
					<span>{label}</span>
					<Icon name="arrow" />
				</Link>
			)}
		</div>
	);
}
