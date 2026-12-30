"use client";
import { useEffect, useRef } from "react";

/** Small phones: the five tabs are wider than the screen, so the row starts at the one that is open. */
export function CtvTabInView({ tab }: { tab: string }) {
	const here = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const row = here.current?.parentElement;
		const open = row?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!row || !open) return;
		const edge = 16;
		const show = () => {
			const past =
				open.getBoundingClientRect().right -
				row.getBoundingClientRect().right +
				edge;
			if (past > 0) row.scrollLeft += past;
		};
		show();
		window.addEventListener("resize", show);
		return () => window.removeEventListener("resize", show);
	}, [tab]);
	return <span ref={here} hidden />;
}
