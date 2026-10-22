"use client";
import { usePathname } from "next/navigation";
import { type ReactNode, ViewTransition } from "react";

/**
 * Route change = one short opacity cross-fade of the page body (see .page-fade in globals.css), nothing moves.
 * Keyed by pathname so the old and new page are a separate exit/enter pair: each snapshot stays where it was on
 * screen (no morph between pages of different height or scroll position). `default="none"` keeps every other
 * update quiet: Suspense reveals (skeleton → content), filter/search-param changes, in-page state.
 * One wrapper element means one snapshot per side instead of one per top-level section.
 */
export function PageTransition({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	return (
		<ViewTransition
			key={pathname}
			enter="page-fade"
			exit="page-fade"
			default="none"
		>
			<div className="page-view">{children}</div>
		</ViewTransition>
	);
}
