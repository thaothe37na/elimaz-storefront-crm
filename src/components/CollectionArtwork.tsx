import Image from "next/image";
import type { PublicProduct } from "../features/commerce/contracts";
export function CollectionArtwork({
	products,
	priority = false,
}: {
	products: PublicProduct[];
	priority?: boolean;
}) {
	return (
		<div className="collection-artwork">
			{products.map((product, i) => {
				const photo = Object.values(product.galleryByColor)[0]?.[0];
				return (
					<div key={product.id}>
						{photo ? (
							<Image
								src={photo.url}
								alt={photo.alt}
								fill
								priority={priority && i === 0}
								sizes="(min-width:768px) 25vw, 50vw"
							/>
						) : (
							<span>ELIMAZ</span>
						)}
					</div>
				);
			})}
		</div>
	);
}
