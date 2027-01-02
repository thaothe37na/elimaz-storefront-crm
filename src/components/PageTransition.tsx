"use client";
import { usePathname } from "next/navigation";
import {
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	ViewTransition,
} from "react";

/** A page transition still running after this long is cut: the new page shows at once (owner 05/12, "chốt an toàn"). */
export const TRANSITION_LIMIT_MS = 1000;

type TransitionLike = { finished: Promise<unknown>; skipTransition(): void };
type UpdateCallback = () => unknown;
type StartArg = UpdateCallback | { update?: UpdateCallback } | undefined;
type DocumentLike = {
	startViewTransition?: (arg?: never) => TransitionLike;
};

/**
 * Safety cut for the View Transitions API (owner 05/12): on WebKit a page change could fetch the next page and then
 * stay on the old one (Linux WebKit, about 4 page changes in 100 with transitions on, none with them off; in some of
 * them the browser had not even run the update that puts the new page in). For every transition React's
 * <ViewTransition> starts on `doc`: if after `limitMs` the browser has not run the update, it is run here (once: a
 * late call from the browser does nothing); a transition not finished by then is skipped with skipTransition(), so the
 * new page shows as it is. A normal page change (~300 ms, see .page-fade in globals.css) finishes long before and looks
 * exactly as before. Installed once per document; returns a function that removes it.
 */
export function guardViewTransitions(
	doc: DocumentLike,
	limitMs = TRANSITION_LIMIT_MS,
): () => void {
	const original = doc.startViewTransition;
	if (typeof original !== "function") return () => undefined;
	const guarded = function (this: unknown, arg?: never) {
		const given = arg as StartArg;
		const update = typeof given === "function" ? given : given?.update;
		let ran = false;
		let result: unknown;
		const once = () => {
			if (!ran) {
				ran = true;
				result = update?.();
			}
			return result;
		};
		const wrapped =
			typeof given === "function"
				? once
				: given && typeof given === "object"
					? { ...given, update: once }
					: given;
		const transition = original.call(this ?? doc, wrapped as never);
		let done = false;
		const timer = setTimeout(() => {
			if (done) return;
			if (!ran) void Promise.resolve(once()).catch(() => undefined);
			transition.skipTransition();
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
 * How pages change in this browser. Safari and every browser on iPhone (WebKit, `vendor` "Apple Computer, Inc."): the
 * View Transitions API is switched off (`plain`). There a page change could freeze the whole page for about 5 s after
 * the tap, next page already fetched (seen 02/01/2027 on "Mua ngay" and a menu link; on Linux WebKit 9 page changes in
 * 300 with the API, 0 in 300 without). Timers freeze with it, so guardViewTransitions cannot cut it short. React then
 * swaps the page at once and the new page fades in with plain CSS (`data-page-fade` in globals.css). Other browsers
 * keep the transition with the safety cut.
 */
export function setUpPageChanges(
	doc: DocumentLike,
	vendor: string,
): { plain: boolean; remove: () => void } {
	if (!vendor.startsWith("Apple"))
		return { plain: false, remove: guardViewTransitions(doc) };
	if (typeof doc.startViewTransition !== "function")
		return { plain: true, remove: () => undefined };
	// Shadows the browser's method; deleting the shadow brings it back.
	doc.startViewTransition = undefined;
	return {
		plain: true,
		remove: () => {
			delete doc.startViewTransition;
		},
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
	const plain = useRef(false);
	const shown = useRef(pathname);
	useEffect(() => {
		const setUp = setUpPageChanges(
			document as DocumentLike,
			navigator.vendor ?? "",
		);
		plain.current = setUp.plain;
		return setUp.remove;
	}, []);
	// Set at the first page change, not at load: the page the shopper lands on must show at once, without a fade.
	useLayoutEffect(() => {
		if (shown.current === pathname) return;
		shown.current = pathname;
		if (plain.current) document.documentElement.dataset.pageFade = "";
	}, [pathname]);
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
