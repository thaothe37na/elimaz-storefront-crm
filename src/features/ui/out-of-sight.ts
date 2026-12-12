"use client";
import { type RefObject, useEffect, useState } from "react";

/**
 * Whether an element is not fully on screen, on screens matching `query` only (false elsewhere). Laptop cart and
 * checkout (lab "Thanh lịch tối giản", 03/11): the bottom bar slides in while the summary's own order button is out of
 * sight, e.g. a summary taller than a 660px screen. Read on scroll and resize, not by an intersection observer: a quick
 * fling crosses no edge, and a sticky summary moves without crossing one.
 */
export function useOutOfSight(
	target: RefObject<HTMLElement | null>,
	/** Optional: watch this element inside the target instead (the summary's order button). */
	inner?: string,
	query = "(min-width: 760px) and (min-height: 561px)",
) {
	const [out, setOut] = useState(false);
	useEffect(() => {
		const media = matchMedia(query);
		let frame = 0;
		const check = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const box = target.current;
				const el = inner ? box?.querySelector<HTMLElement>(inner) : box;
				if (!el || !media.matches) return setOut(false);
				const r = el.getBoundingClientRect();
				setOut(r.height > 0 && (r.top < 0 || r.bottom > innerHeight));
			});
		};
		check();
		addEventListener("scroll", check, { passive: true });
		addEventListener("resize", check);
		const observer = new ResizeObserver(check);
		if (target.current) observer.observe(target.current);
		if (document.body) observer.observe(document.body);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener("scroll", check);
			removeEventListener("resize", check);
			observer.disconnect();
		};
	}, [target, inner, query]);
	return out;
}
