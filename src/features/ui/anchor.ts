import type { CSSProperties } from "react";

/** Laptops (≥1000px): choices open as a list right under the button that opened them (owner 04/11). */
export const DROPDOWN_QUERY = "(min-width: 1000px)";

/**
 * Inline placement for a dropdown panel under `button`: `width` px wide, its left edge under the button (or its right
 * edge, `align: "right"`, for buttons near the right side), kept 16px inside the window. Like a native select, it
 * opens above the button instead when less than `need` px is left below and there is more room above. Returns
 * undefined below 1000px, where the same choice opens as a sheet from the bottom.
 */
export function dropdownBelow(
	button: Element | null | undefined,
	width: number,
	align: "left" | "right" = "left",
	need = 360,
): CSSProperties | undefined {
	if (!button || !matchMedia(DROPDOWN_QUERY).matches) return undefined;
	const r = button.getBoundingClientRect();
	const wanted = align === "right" ? r.right - width : r.left;
	const left = Math.round(
		Math.max(16, Math.min(wanted, innerWidth - width - 16)),
	);
	const below = innerHeight - r.bottom - 24,
		above = r.top - 24;
	if (below < need && above > below) {
		const bottom = Math.round(innerHeight - r.top + 8);
		return {
			top: "auto",
			bottom,
			left,
			width,
			maxHeight: `calc(100dvh - ${bottom + 16}px)`,
		};
	}
	const top = Math.round(r.bottom + 8);
	return {
		top,
		left,
		width,
		maxHeight: `calc(100dvh - ${top + 16}px)`,
	};
}

/**
 * Like dropdownBelow, but when the list does not fit under the button it opens right beside it (to its right, top
 * aligned with the button and kept inside the window) instead of above it, so it never covers what the button
 * belongs to (owner 04/11: "popup ngay cạnh đó là được"). Falls back to dropdownBelow when there is no room beside.
 */
export function dropdownBeside(
	button: Element | null | undefined,
	width: number,
	height: number,
): CSSProperties | undefined {
	if (!button || !matchMedia(DROPDOWN_QUERY).matches) return undefined;
	const r = button.getBoundingClientRect();
	if (innerHeight - r.bottom - 24 >= height)
		return dropdownBelow(button, width, "left", height);
	const left = Math.round(r.right + 12);
	if (left + width > innerWidth - 16)
		return dropdownBelow(button, width, "left", height);
	const top = Math.round(
		Math.max(16, Math.min(r.top - 8, innerHeight - height - 16)),
	);
	return { top, left, width, maxHeight: `calc(100dvh - ${top + 16}px)` };
}
