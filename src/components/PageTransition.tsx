"use client";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, ViewTransition } from "react";

/** A page transition still running after this long is cut: the new page shows at once (owner 05/12, "chốt an toàn"). */
export const TRANSITION_LIMIT_MS = 1000;

type TransitionLike = { finished: Promise<unknown>; skipTransition(): void };
type DocumentLike = {
	startViewTransition?: (...args: never[]) => TransitionLike;
};

/**
 * Safety cut for the View Transitions API (owner 05/12): on WebKit a page change could fetch the next page and then
 * stay on the old one while a transition never finished (Linux WebKit, about 4 page changes in 100 with transitions
 * on, none with them off). Every transition started on `doc` (React's <ViewTransition> starts them) that has not
 * finished after `limitMs` is skipped with skipTransition(), which shows the new page as it is. A normal page change
 * (~300 ms, see .page-fade in globals.css) finishes long before and looks exactly as before. Installed once per
 * document; returns a function that removes it.
 */
export function guardViewTransitions(
	doc: DocumentLike,
	limitMs = TRANSITION_LIMIT_MS,
): () => void {
	const original = doc.startViewTransition;
	if (typeof original !== "function") return () => undefined;
	const guarded = function (this: unknown, ...args: never[]) {
		const transition = original.apply(this ?? doc, args);
		let done = false;
		const timer = setTimeout(() => {
			if (!done) transition.skipTransition();
		}, limitMs);
		const settle = () => {
			done = true;
			clearTimeout(timer);
		};
		transition.finished.then(settle, settle);
		return transition;
	};
	doc.startViewTransition = guarded;
	return () => {
		if (doc.startViewTransition === guarded) doc.startViewTransition = original;
	};
}

/**
 * Route change = one short opacity cross-fade of the page body (see .page-fade in globals.css), nothing moves.
 * Keyed by pathname so the old and new page are a separate exit/enter pair: each snapshot stays where it was on
 * screen (no morph between pages of different height or scroll position). `default="none"` keeps every other
 * update quiet: Suspense reveals (skeleton → content), filter/search-param changes, in-page state.
 * One wrapper element means one snapshot per side instead of one per top-level section.
 */
export function PageTransition({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	useEffect(() => guardViewTransitions(document as DocumentLike), []);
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
