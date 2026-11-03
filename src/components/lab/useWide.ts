"use client";
import { useSyncExternalStore } from "react";

/** The lab's laptop layout starts at 760px (lab.css @media (min-width: 760px)); phones below. */
const WIDE = "(min-width: 760px)";
const subscribe = (change: () => void) => {
	const list = matchMedia(WIDE);
	list.addEventListener("change", change);
	return () => list.removeEventListener("change", change);
};
export function useWide() {
	return useSyncExternalStore(
		subscribe,
		() => matchMedia(WIDE).matches,
		() => false,
	);
}
