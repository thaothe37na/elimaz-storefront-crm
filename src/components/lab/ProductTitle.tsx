"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/**
 * Product page title. Nhanh names can be very long, so the title shows two lines with "…" and a ▾ that opens the
 * full name, as SHEIN does (owner 04/11: keep the full name, never break the layout). The whole name stays in the
 * h1 for search engines and screen readers; the ▾ appears only when the name is actually cut.
 */
export function ProductTitle({ name }: { name: string }) {
	const title = useRef<HTMLHeadingElement>(null);
	const [open, setOpen] = useState(false);
	const [cut, setCut] = useState(false);
	useEffect(() => {
		const el = title.current;
		if (!el) return;
		const measure = () => {
			if (!el.classList.contains("clamped")) return;
			setCut(el.scrollHeight > el.clientHeight + 1);
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	return (
		<div className={"ptitle" + (open ? " open" : "")}>
			<h1
				ref={title}
				id="product-title"
				className={"h-disp" + (open ? "" : " clamped")}
			>
				{name}
			</h1>
			{(cut || open) && (
				<button
					type="button"
					className="tap ptitle-more"
					aria-expanded={open}
					aria-controls="product-title"
					aria-label={open ? "Thu gọn tên sản phẩm" : "Xem đầy đủ tên sản phẩm"}
					onClick={() => setOpen(!open)}
				>
					<Icon name="down" />
				</button>
			)}
		</div>
	);
}
