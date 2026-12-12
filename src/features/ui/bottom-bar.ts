"use client";
import { type RefObject, useEffect } from "react";

/**
 * A bar fixed to the bottom of the screen (cart total, checkout dock) reserves exactly its own height at the end of
 * the page, measured live: on narrow phones its text wraps and it grows, and a fixed reserve then hid the last
 * lines of the page (layout matrix, 2026-10-24).
 */
export function useBottomBarSpace(bar: RefObject<HTMLElement | null>) {
	useEffect(() => {
		const el = bar.current;
		if (!el) return;
		const root = document.documentElement;
		const sync = () => {
			const style = getComputedStyle(el);
			// A fixed element has no offsetParent, so read its own styles: hidden (keyboard open) reserves 0. On a laptop
			// the bar slides in (class "show") only while the summary's own button is out of sight: it reserves its height
			// just then, so the end of the page never sits under it.
			const shown =
				style.position === "fixed" &&
				style.display !== "none" &&
				(!matchMedia("(min-width: 760px) and (min-height: 561px)").matches ||
					el.classList.contains("show"));
			root.style.setProperty(
				"--bottom-bar",
				shown ? `${el.offsetHeight}px` : "0px",
			);
		};
		sync();
		const observer = new ResizeObserver(sync);
		observer.observe(el);
		const classes = new MutationObserver(sync);
		classes.observe(el, { attributes: true, attributeFilter: ["class"] });
		addEventListener("resize", sync);
		return () => {
			observer.disconnect();
			classes.disconnect();
			removeEventListener("resize", sync);
			root.style.removeProperty("--bottom-bar");
		};
	});
}
