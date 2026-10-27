"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { galleryFrames } from "../features/catalog/variant-selection";
import type { PublicProduct } from "../features/commerce/contracts";
import { Dialog } from "./Dialog";
import Image from "./Photo";
export function ProductGallery({
	product,
	color,
	onColor,
}: {
	product: PublicProduct;
	color: string;
	onColor: (color: string) => void;
}) {
	const frames = useMemo(
		() => galleryFrames(product.galleryByColor),
		[product.galleryByColor],
	);
	const initial = Math.max(
		0,
		frames.findIndex((f) => f.color === color),
	);
	const [selected, setSelected] = useState(initial),
		[zoom, setZoom] = useState(false),
		[magnified, setMagnified] = useState(false),
		[failed, setFailed] = useState<string[]>([]),
		[peeked, setPeeked] = useState<number | null>(null);
	const track = useRef<HTMLDivElement>(null),
		active = useRef(initial),
		zoomFocus = useRef<HTMLElement | null>(null),
		// Hovering a thumbnail shows that photo without choosing it (owner 27/10): the colour, and with it the chosen
		// size, only change on click. Leaving the thumbnails goes back to the chosen photo.
		peeking = useRef(false);
	useEffect(() => {
		if (frames[active.current]?.color === color) return;
		const index = Math.max(
			0,
			frames.findIndex((f) => f.color === color),
		);
		active.current = index;
		setSelected(index);
		track.current?.scrollTo({
			left: index * track.current.clientWidth,
			behavior: "instant",
		});
	}, [color, frames]);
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
	const show = (index: number) =>
		track.current?.scrollTo({
			left: index * track.current.clientWidth,
			behavior: "instant",
		});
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
		track.current?.scrollTo({
			left: bounded * track.current.clientWidth,
			behavior: "instant",
		});
		if (frames[bounded].color !== color) onColor(frames[bounded].color);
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
	const frame = frames[selected];
	if (!frames.length)
		return (
			<div className="gallery-missing">Ảnh sản phẩm đang được bổ sung</div>
		);
	return (
		<div className="product-gallery">
			<div
				ref={track}
				className="product-gallery-track"
				role="region"
				aria-roledescription="carousel"
				tabIndex={0}
				aria-label="Ảnh theo màu sản phẩm"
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
						if (frames[index].color !== color) onColor(frames[index].color);
					}
				}}
			>
				{frames.map(({ color: c, image }, index) => (
					<div className="gallery-slide" key={c + image.url}>
						{failed.includes(image.url) ? (
							<div className="gallery-image-error" role="status">
								<p>Chưa tải được ảnh màu {c}.</p>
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
									sizes="(min-width:1000px) 50vw,100vw"
									priority={index === initial}
									onError={() =>
										setFailed((old) =>
											old.includes(image.url) ? old : [...old, image.url],
										)
									}
								/>
								<button
									type="button"
									className="gallery-zoom-target"
									aria-label={`Phóng to ảnh màu ${c}${frames.filter((f) => f.color === c).length > 1 ? " " + (index + 1) : ""}`}
									onClick={(e) => {
										choose(index);
										openZoom(e.currentTarget);
									}}
								/>
							</>
						)}
						<span className="gallery-counter" aria-hidden="true">
							{index + 1} / {frames.length}
						</span>
					</div>
				))}
			</div>
			<div
				className="gallery-controls gallery-dots"
				aria-label="Chọn ảnh sản phẩm"
			>
				{frames.map(({ color: c, image }, index) => (
					<button
						key={c + image.url}
						type="button"
						aria-label={`Ảnh ${index + 1} · ${c}`}
						aria-current={index === (peeked ?? selected) ? "true" : undefined}
						onClick={() => choose(index)}
					>
						<span />
					</button>
				))}
			</div>
			<div className="gallery-thumbnails" onMouseLeave={endPeek}>
				{frames.map(({ color: c, image }, index) => (
					<button
						key={c + image.url}
						aria-label={
							"Xem ảnh màu " +
							c +
							(frames.filter((f) => f.color === c).length > 1
								? " " + (index + 1)
								: "")
						}
						aria-pressed={selected === index}
						onMouseEnter={() => peek(index)}
						onClick={() => choose(index)}
					>
						<Image src={image.url} alt="" width={48} height={72} />
						<span>{c}</span>
					</button>
				))}
			</div>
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
						{frame.color}
						{product.code ? " · " + product.code : ""}
					</p>
					<div className="zoom-colors" aria-label="Xem ảnh theo màu">
						{[...new Set(frames.map((f) => f.color))].map((c) => (
							<button
								type="button"
								key={c}
								aria-pressed={frame.color === c}
								onClick={() => {
									setMagnified(false);
									choose(frames.findIndex((f) => f.color === c));
								}}
							>
								{c}
							</button>
						))}
					</div>
				</div>
			</Dialog>
		</div>
	);
}
