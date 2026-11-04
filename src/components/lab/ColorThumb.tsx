import { swatchStyle } from "../../features/catalog/swatch";
import Image from "../Photo";

/**
 * A colour shown as a small round crop of the product's own photo in that colour (owner 04/11: "dùng ảnh thu nhỏ thay
 * chấm"): the real fabric instead of a colour guessed from its Nhanh name, so "Xanh navy" and "Xanh lavy" no longer
 * look the same. The crop zooms into the middle of the photo, where the garment is. No photo → the named dot.
 */
export function ColorThumb({
	color,
	src,
	className = "",
}: {
	color: string;
	src?: string;
	className?: string;
}) {
	if (!src)
		return (
			<i
				className={"cthumb is-dot " + className}
				style={swatchStyle(color)}
				aria-hidden="true"
			/>
		);
	return (
		<i className={"cthumb " + className} aria-hidden="true">
			<Image src={src} alt="" fill sizes="48px" />
		</i>
	);
}
