"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { colorLabel } from "../features/catalog/swatch";
import { galleryFrames } from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { Dialog } from "./Dialog";
import Image from "./Photo";
/**
 * Only the chosen colour's photos (owner 27/10, as Yody, Coolmate and Zara do): swiping, hovering or picking a
 * thumbnail never changes the colour behind the shopper's back, so the photos always show what goes in the cart.
 * Other colours are one tap away on the colour swatches, or in the zoom view.
 */
export function ProductGallery({
	product,
	color,
	onColor,
}: {
	product: PublicProduct;
	color: string;
	onColor: (color: string) => void;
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
		[failed, setFailed] = useState<string[]>([]),
		[peeked, setPeeked] = useState<number | null>(null);
	const track = useRef<HTMLDivElement>(null),
		active = useRef(0),
		zoomFocus = useRef<HTMLElement | null>(null),
		// Hovering a thumbnail shows that photo without choosing it; leaving the thumbnails goes back.
		peeking = useRef(false);
	const show = (index: number) =>
		track.current?.scrollTo({
			left: index * track.current.clientWidth,
			behavior: "instant",
		});
	// A new colour starts from its first photo.
	useEffect(() => {
		peeking.current = false;
		setPeeked(null);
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
	function peek(index: number) {
		if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
		peeking.current = true;
		setPeeked(index);
		show(index);
	}
	function endPeek() {
		if (!peeking.current) return;
		peeking.current = false;
		setPeeked(null);
		show(active.current);
	}
	function choose(index: number) {
		peeking.current = false;
		setPeeked(null);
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
			<div className="gallery-missing">
				{all.length
					? `Ảnh màu ${label} đang được bổ sung`
					: "Ảnh sản phẩm đang được bổ sung"}
			</div>
		);
	const many = frames.length > 1;
	// Desktop keeps the thumbnail column for the whole product when any colour has several photos, so switching to a
	// one-photo colour never shifts the page sideways.
	const thumbnailColumn = all.length > colorsWithPhotos.length;
	return (
		<div
			className={
				"product-gallery" + (thumbnailColumn ? " with-thumbnails" : "")
			}
		>
			<div
				ref={track}
				className="product-gallery-track"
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
					if (peeking.current) return;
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
							<div className="gallery-image-error" role="status">
								<p>Chưa tải được ảnh màu {label}.</p>
								<button
									type="button"
									className="text-link"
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
									sizes="(min-width:1000px) 580px,100vw"
									priority={index === 0}
									onError={() =>
										setFailed((old) =>
											old.includes(image.url) ? old : [...old, image.url],
										)
									}
								/>
								<button
									type="button"
									className="gallery-zoom-target"
									aria-label={`Phóng to ảnh${many ? ` ${index + 1}` : ""} · ${label}`}
									onClick={(e) => {
										choose(index);
										openZoom(e.currentTarget);
									}}
								/>
							</>
						)}
						{many && (
							<span className="gallery-counter" aria-hidden="true">
								{index + 1} / {frames.length}
							</span>
						)}
					</div>
				))}
			</div>
			{many && (
				<>
					<div
						className="gallery-controls gallery-dots"
						aria-label="Chọn ảnh sản phẩm"
					>
						{frames.map(({ image }, index) => (
							<button
								key={image.url}
								type="button"
								aria-label={`Ảnh ${index + 1} · ${label}`}
								aria-current={
									index === (peeked ?? selected) ? "true" : undefined
								}
								onClick={() => choose(index)}
							>
								<span />
							</button>
						))}
					</div>
					<div className="gallery-thumbnails" onMouseLeave={endPeek}>
						{frames.map(({ image }, index) => (
							<button
								key={image.url}
								type="button"
								aria-label={`Xem ảnh ${index + 1} · ${label}`}
								aria-pressed={selected === index}
								onMouseEnter={() => peek(index)}
								onClick={() => choose(index)}
							>
								<Image src={image.url} alt="" width={56} height={84} />
							</button>
						))}
					</div>
				</>
			)}
			<Dialog
				title="Xem ảnh"
				open={zoom}
				onOpenChange={setZoom}
				returnFocusRef={zoomFocus}
				variant="gallery"
			>
				<div className="zoom-sheet">
					<div className={"zoom-surface" + (magnified ? " zoomed" : "")}>
						<Image
							src={frame.image.url}
							alt={frame.image.alt}
							width={1024}
							height={1536}
							className="zoom-image"
						/>
					</div>
					<button
						type="button"
						className="button secondary full"
						aria-pressed={magnified}
						onClick={() => setMagnified((x) => !x)}
					>
						{magnified ? "Thu nhỏ ảnh" : "Phóng to ảnh"}
					</button>
					<p className="zoom-caption">
						{label}
						{many ? ` · ${selected + 1}/${frames.length}` : ""}
						{product.code ? " · " + product.code : ""}
					</p>
					{colorsWithPhotos.length > 1 && (
						<div className="zoom-colors" aria-label="Xem ảnh theo màu">
							{colorsWithPhotos.map((c) => (
								<button
									type="button"
									key={c}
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
				</div>
			</Dialog>
		</div>
	);
}
