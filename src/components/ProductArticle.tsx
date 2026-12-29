"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/** Taller than this and the article opens cut (320px, lab-adapt.css): the button must reveal more than a line or two. */
const WHOLE_HEIGHT = 460;
const useBrowserLayoutEffect =
	typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The shop's article under the facts in "Thông tin sản phẩm" (owner 29/12, chốt): headings, photos and lists as staff
 * wrote them; a long one shows its beginning and "Xem thêm". `html` is built and escaped by the CRM and checked by
 * safeArticleHtml on the server.
 */
export function ProductArticle({ html }: { html: string }) {
	const body = useRef<HTMLDivElement>(null);
	const [long, setLong] = useState(true),
		[open, setOpen] = useState(false);
	// One object per article: React writes innerHTML again whenever this object changes (photos would load again).
	const content = useMemo(() => ({ __html: html }), [html]);
	useBrowserLayoutEffect(() => {
		const el = body.current;
		if (!el) return;
		const measure = () => {
			// 0 while the section is folded: keep the last answer.
			if (!el.scrollHeight) return;
			// A lazy photo has no height yet: count it as a 4:5 one, or the article would show whole and then cut itself
			// under the reader when the photo arrives.
			let height = el.scrollHeight;
			for (const img of el.querySelectorAll("img"))
				if (!img.naturalWidth && !img.closest("[hidden]"))
					height += Math.min(el.clientWidth, 480) * 1.25;
			setLong(height > WHOLE_HEIGHT);
		};
		// A photo that cannot load leaves no broken picture and no caption about it.
		const drop = (img: HTMLImageElement) => {
			const figure = img.closest("figure");
			if (figure) figure.hidden = true;
			measure();
		};
		const onError = (e: Event) => {
			if (e.target instanceof HTMLImageElement) drop(e.target);
		};
		el.addEventListener("error", onError, true);
		for (const img of el.querySelectorAll("img"))
			if (img.complete && img.currentSrc && !img.naturalWidth) drop(img);
		measure();
		const sizes = new ResizeObserver(measure);
		for (const block of el.children) sizes.observe(block);
		return () => {
			el.removeEventListener("error", onError, true);
			sizes.disconnect();
		};
	}, [html]);
	function toggle() {
		setOpen(!open);
		// Folding from the end of a long article: back to its beginning, not somewhere in the sections below.
		if (open) body.current?.scrollIntoView({ block: "start" });
	}
	return (
		<div className="pd-article">
			<div
				ref={body}
				id="product-article"
				className={"pd-article-body" + (long && !open ? " is-cut" : "")}
				dangerouslySetInnerHTML={content}
			/>
			{long && (
				<button
					type="button"
					className="btn btn-line wide"
					aria-expanded={open}
					aria-controls="product-article"
					onClick={toggle}
				>
					{open ? "Thu gọn" : "Xem thêm"}
				</button>
			)}
		</div>
	);
}
