"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { colorLabel } from "../features/catalog/swatch";
import { galleryFrames } from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import Image from "./Photo";
/**
 * Only the chosen colour's photos (owner 27/10, as Yody, Coolmate and Zara do): swiping or zooming never changes the
 * colour behind the shopper's back, so the photos always show what goes in the cart. Other colours are one tap away
 * on the colour choices, or in the zoom view. Lab "Thanh lịch tối giản": phones swipe through the photos (dots under
 * them); laptops show every photo of the colour in two columns beside the details. Each photo has a zoom button.
 */
export function ProductGallery({
	product,
	color,
	onColor,
	discount,
}: {
	product: PublicProduct;
	color: string;
	onColor: (color: string) => void;
	/** "−30%" on the first photo while a sale applies. */
	discount?: number;
}) {
	const all = useMemo(
		() => galleryFrames(product.galleryByColor),
		[product.galleryByColor],
	);
	const frames = useMemo(
		() => all.filter((f) => f.color === color),
		[all, color],
	);
	const colorsWithPhotos = useMemo(
		() => [...new Set(all.map((f) => f.color))],
		[all],
	);
	const label = colorLabel(color);
	const [selected, setSelected] = useState(0),
		[zoom, setZoom] = useState(false),
		[magnified, setMagnified] = useState(false),
		[failed, setFailed] = useState<string[]>([]);
	const track = useRef<HTMLDivElement>(null),
		active = useRef(0),
		zoomFocus = useRef<HTMLElement | null>(null);
	const show = (index: number) =>
		track.current?.scrollTo({
			left: index * track.current.clientWidth,
			behavior: "instant",
		});
	// A new colour starts from its first photo.
	useEffect(() => {
		active.current = 0;
		setSelected(0);
		track.current?.scrollTo({ left: 0, behavior: "instant" });
	}, [color]);
	useEffect(() => {
		const node = track.current;
		if (!node) return;
		const observer = new ResizeObserver(() =>
			node.scrollTo({
				left: active.current * node.clientWidth,
				behavior: "instant",
			}),
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	function choose(index: number) {
		const bounded = Math.max(0, Math.min(frames.length - 1, index));
		active.current = bounded;
		setSelected(bounded);
		show(bounded);
	}
	// The clicked control, not document.activeElement: Safari does not focus buttons on mouse click.
	function openZoom(opener?: EventTarget | null) {
		zoomFocus.current =
			opener instanceof HTMLElement
				? opener
				: document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
		setMagnified(false);
		setZoom(true);
	}
	const frame = frames[Math.min(selected, frames.length - 1)];
	if (!frame)
		return (
			<div className="product-gallery">
				<div className="gal">
					<div>
						<span className="gerr gallery-missing">
							{all.length
								? `Ảnh màu ${label} đang được bổ sung`
								: "Ảnh sản phẩm đang được bổ sung"}
						</span>
					</div>
				</div>
			</div>
		);
	const many = frames.length > 1;
	return (
		<div className="product-gallery">
			<div
				ref={track}
				className="gal product-gallery-track"
				role="region"
				aria-roledescription="carousel"
				tabIndex={0}
				aria-label={`Ảnh sản phẩm màu ${label}`}
				onKeyDown={(e) => {
					if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
						e.preventDefault();
						choose(selected + (e.key === "ArrowLeft" ? -1 : 1));
					}
				}}
				onScroll={(e) => {
					const node = e.currentTarget;
					const index = Math.round(node.scrollLeft / node.clientWidth);
					if (frames[index] && active.current !== index) {
						active.current = index;
						setSelected(index);
					}
				}}
			>
				{frames.map(({ image }, index) => (
					<div className="gallery-slide" key={image.url}>
						{failed.includes(image.url) ? (
							<div className="gerr" role="status">
								<Icon name="info" />
								<span>Chưa tải được ảnh màu {label}.</span>
								<button
									type="button"
									className="btn btn-line sm"
									onClick={() =>
										setFailed((old) => old.filter((url) => url !== image.url))
									}
								>
									Thử tải lại ảnh
								</button>
							</div>
						) : (
							<>
								<Image
									src={image.url}
									alt={image.alt}
									fill
									sizes="(min-width:760px) 34vw, 100vw"
									priority={index === 0}
									onError={() =>
										setFailed((old) =>
											old.includes(image.url) ? old : [...old, image.url],
										)
									}
								/>
								<button
									type="button"
									className="zoom-b tap"
									aria-label={`Phóng to ảnh${many ? ` ${index + 1}` : ""} · ${label}`}
									onClick={(e) => {
										choose(index);
										openZoom(e.currentTarget);
									}}
								>
									<Icon name="zoom" />
								</button>
							</>
						)}
						{index === 0 && discount ? (
							<span className="tagd2">−{discount}%</span>
						) : null}
					</div>
				))}
			</div>
			{many && (
				<div className="gal-dots gallery-dots" aria-hidden="true">
					{frames.map(({ image }, index) => (
						<i
							key={image.url}
							className={index === selected ? "on" : undefined}
						/>
					))}
				</div>
			)}
			<Dialog
				title="Xem ảnh"
				open={zoom}
				onOpenChange={setZoom}
				returnFocusRef={zoomFocus}
				variant="gallery"
			>
				<div className={"zimg" + (magnified ? " big" : "")}>
					<Image
						src={frame.image.url}
						alt={frame.image.alt}
						width={1024}
						height={1536}
						className="zoom-image"
					/>
				</div>
				<div className="zbar">
					{many && (
						<button
							type="button"
							className="tap"
							aria-label="Ảnh trước"
							onClick={() =>
								choose(selected - 1 < 0 ? frames.length - 1 : selected - 1)
							}
						>
							<Icon name="back" />
						</button>
					)}
					<span>
						{label}
						{many ? ` · ${selected + 1} / ${frames.length}` : ""}
						{product.code ? " · " + product.code : ""}
					</span>
					<button
						type="button"
						className="tap"
						aria-pressed={magnified}
						aria-label={magnified ? "Thu nhỏ ảnh" : "Phóng to ảnh"}
						onClick={() => setMagnified((x) => !x)}
					>
						<Icon name="zoom" />
					</button>
					{many && (
						<button
							type="button"
							className="tap"
							aria-label="Ảnh sau"
							onClick={() => choose((selected + 1) % frames.length)}
						>
							<Icon name="right" />
						</button>
					)}
				</div>
				{colorsWithPhotos.length > 1 && (
					<div className="zcol" role="group" aria-label="Xem ảnh theo màu">
						{colorsWithPhotos.map((c) => (
							<button
								type="button"
								key={c}
								className="chip"
								aria-pressed={c === color}
								onClick={() => {
									setMagnified(false);
									onColor(c);
								}}
							>
								{colorLabel(c)}
							</button>
						))}
					</div>
				)}
			</Dialog>
		</div>
	);
}
