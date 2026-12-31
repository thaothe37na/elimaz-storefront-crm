"use client";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { isPaymentPath } from "../features/checkout/payment-path";

/**
 * Drop-in `next/link`: nothing is fetched while a link merely flashes past (pages here are rendered per request,
 * and a page full of links used to fire 20–40 background requests competing with images and fonts). The whole
 * destination page is prefetched once the shopper shows intent:
 * - pointer over or keyboard focus (desktop), so the click usually opens an already-loaded page;
 * - on touch screens, which have no hover, a link that stays on screen for a moment (owner 2026-10-25: moving
 *   between pages felt slow on 5G, since the server is far away and every tap waited for it). At most
 *   TOUCH_BUDGET pages per page view, so a long list never floods the server.
 * An explicit `prefetch` prop is respected.
 * Leaving a payment link's page loads the next page anew: its address holds a secret, and the measuring tools started
 * on the next page would otherwise still be running when the shopper comes back to it.
 */
const TOUCH_DWELL = 600;
const TOUCH_BUDGET = 12;
let budget = { path: "", left: TOUCH_BUDGET, seen: new Set<string>() };
const touchScreen = () =>
	typeof window !== "undefined" &&
	matchMedia("(hover: none) and (pointer: coarse)").matches;

export default function Link({
	prefetch,
	onMouseEnter,
	onTouchStart,
	onFocus,
	...props
}: ComponentProps<typeof NextLink>) {
	const [intent, setIntent] = useState(false);
	const ref = useRef<HTMLAnchorElement>(null);
	const pathname = usePathname();
	useEffect(() => {
		const el = ref.current;
		if (intent || prefetch !== undefined || !el || !touchScreen()) return;
		if (!("IntersectionObserver" in window)) return;
		let timer = 0;
		const observer = new IntersectionObserver(
			([entry]) => {
				clearTimeout(timer);
				if (!entry?.isIntersecting) return;
				timer = window.setTimeout(() => {
					if (budget.path !== pathname)
						budget = { path: pathname, left: TOUCH_BUDGET, seen: new Set() };
					// A card's photo and name point to the same page: fetch it once.
					const key = el.pathname;
					if (budget.seen.has(key)) return observer.disconnect();
					if (budget.left <= 0) return;
					budget.left--;
					budget.seen.add(key);
					setIntent(true);
					observer.disconnect();
				}, TOUCH_DWELL);
			},
			{ threshold: 0.5 },
		);
		observer.observe(el);
		return () => {
			clearTimeout(timer);
			observer.disconnect();
		};
	}, [intent, prefetch, pathname]);
	return (
		<NextLink
			{...props}
			ref={ref}
			prefetch={prefetch ?? intent}
			{...(isPaymentPath(pathname) && {
				onNavigate: (e) => {
					if (!ref.current) return;
					e.preventDefault();
					location.assign(ref.current.href);
				},
			})}
			onMouseEnter={(e) => {
				setIntent(true);
				onMouseEnter?.(e);
			}}
			onTouchStart={(e) => {
				setIntent(true);
				onTouchStart?.(e);
			}}
			onFocus={(e) => {
				setIntent(true);
				onFocus?.(e);
			}}
		/>
	);
}
