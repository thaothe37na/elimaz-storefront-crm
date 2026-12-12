"use client";
import { useEffect } from "react";

/**
 * Keeps sheets and full-screen panels inside the part of the screen the shopper can see while the on-screen
 * keyboard is open (owner 2026-10-25: on iPhone the ward list slid under the keyboard). iOS Safari does not
 * shrink the page for the keyboard, so `position: fixed; bottom: 0` ends up behind it; the visual viewport says
 * where the visible area really is. Publishes, on <html>:
 *   --kb-inset   space the keyboard (or browser bar) covers at the bottom of the layout viewport
 *   --vv-top     how far iOS scrolled the visible area down
 *   --vv-height  height of the visible area
 * Android Chrome resizes the page itself (viewport `interactive-widget=resizes-content`), so the inset stays 0.
 */
export function KeyboardInset() {
	useEffect(() => {
		const vv = window.visualViewport;
		if (!vv) return;
		const root = document.documentElement.style;
		let frame = 0;
		const update = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const inset = Math.max(0, innerHeight - (vv.height + vv.offsetTop));
				root.setProperty("--kb-inset", `${Math.round(inset)}px`);
				root.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
				root.setProperty("--vv-height", `${Math.round(vv.height)}px`);
			});
		};
		update();
		vv.addEventListener("resize", update);
		vv.addEventListener("scroll", update);
		return () => {
			cancelAnimationFrame(frame);
			vv.removeEventListener("resize", update);
			vv.removeEventListener("scroll", update);
		};
	}, []);
	return null;
}
