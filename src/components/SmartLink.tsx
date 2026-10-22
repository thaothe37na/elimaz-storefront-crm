"use client";
import NextLink from "next/link";
import { type ComponentProps, useState } from "react";

/**
 * Drop-in `next/link`: nothing is fetched while a link is merely on screen (pages here are rendered per request,
 * and a page full of links used to fire 20–40 background requests competing with images and fonts). As soon as
 * the shopper shows intent (pointer over, touch, keyboard focus) the whole destination page is prefetched, so
 * the click usually opens an already-loaded page. An explicit `prefetch` prop is respected.
 */
export default function Link({
	prefetch,
	onMouseEnter,
	onTouchStart,
	onFocus,
	...props
}: ComponentProps<typeof NextLink>) {
	const [intent, setIntent] = useState(false);
	return (
		<NextLink
			{...props}
			prefetch={prefetch ?? intent}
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
