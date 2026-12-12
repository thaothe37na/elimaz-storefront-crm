import type { PublicVariant } from "../commerce/contracts";
export function resolveVariant(
	variants: PublicVariant[],
	color: string,
	size: string,
) {
	return variants.find((v) => v.color === color && v.size === size);
}
export function chooseColor(
	variants: PublicVariant[],
	color: string,
	size: string,
) {
	return { color, size: resolveVariant(variants, color, size) ? size : "" };
}
export function galleryFrames(
	gallery: Record<string, { url: string; alt: string }[]>,
) {
	return Object.entries(gallery).flatMap(([color, images]) => {
		const seen = new Set<string>();
		return images
			.filter((image) => {
				if (seen.has(image.url)) return false;
				seen.add(image.url);
				return true;
			})
			.map((image) => ({ color, image }));
	});
}
