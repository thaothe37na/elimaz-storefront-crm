"use client";
import NextLink from "next/link";
import { type ComponentProps, useState } from "react";

/**
 * Drop-in `next/link`: as soon as the shopper shows intent (pointer over, touch, keyboard focus) the whole
 * destination page is prefetched, so most clicks open an already-loaded page instead of waiting on the server.
 * Links in view still prefetch the light loading shell by default; `prefetch={false}` is respected.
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
			prefetch={prefetch ?? (intent ? true : null)}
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
