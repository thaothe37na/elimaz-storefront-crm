"use client";
import { useMemo, useSyncExternalStore } from "react";
import { newestCart, noteWrite, readJournal, writeJournal } from "./journal";
import {
	addCartLine,
	applyPurchasedLines,
	type CartLine,
	type CartState,
	parseCart,
	reduceCartLine,
	removeCartLineChecked,
	replaceCartLine,
	setCartLine,
	writableCartState,
} from "./model";
import { carrySkip, setSkipped } from "./selection";

const key = "elimaz-cart-v1",
	event = "elimaz-cart-change";
function snapshot() {
	try {
		return localStorage.getItem(key) ?? "";
	} catch {
		return "";
	}
}
function subscribe(notify: () => void) {
	const storage = (e: StorageEvent) => {
		if (e.key === key || e.key === null) notify();
	};
	window.addEventListener("storage", storage);
	window.addEventListener(event, notify);
	return () => {
		window.removeEventListener("storage", storage);
		window.removeEventListener(event, notify);
	};
}
/** Resolves in a new event-loop task (not a microtask), so storage snapshots are taken afresh. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
// Every app writer uses one origin-scoped lock. Never await network work inside it.
async function changeCart(change: (state: CartState) => CartState) {
	if (!navigator.locks) throw new Error("CART_LOCK_UNSUPPORTED");
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		await navigator.locks.request(
			key,
			{ mode: "exclusive", signal: controller.signal },
			async () => {
				// Firefox shares localStorage between tabs through per-task snapshots: a value another tab wrote just
				// before releasing the lock can still be missing from a snapshot opened in the task that got the lock.
				// Read in a fresh task, and keep the lock one more task after writing so this write has reached the
				// other tabs before they read (found 05/11: 2 of 25 two-tab adds lost a line in Firefox).
				await nextTask();
				// Safari can be later still, so the journal says whether this cart was just replaced (journal.ts).
				const journal = await readJournal();
				const now = Date.now();
				const before = newestCart(
					localStorage.getItem(key) ?? "",
					journal,
					now,
				);
				const after = JSON.stringify(change(writableCartState(before || null)));
				// Cart and cleanup receipts commit in a single atomic storage write.
				localStorage.setItem(key, after);
				// Only after the cart is saved: a failed save must not count as the last cart.
				await writeJournal(noteWrite(before, after, journal, now));
				// Last, so the bag count changes together with what the caller shows next (the added panel).
				window.dispatchEvent(new Event(event));
				await nextTask();
			},
		);
	} finally {
		clearTimeout(timer);
	}
}
export function cartWriteMessage(error: unknown) {
	if (error instanceof Error && error.message === "CART_LOCK_UNSUPPORTED")
		return "Trình duyệt chưa hỗ trợ lưu giỏ an toàn. Vui lòng cập nhật hoặc dùng trình duyệt khác.";
	if (error instanceof Error && error.name === "AbortError")
		return "Chưa thể cập nhật giỏ lúc này. Vui lòng thử lại sau ít giây.";
	return null;
}
export async function addToCart(line: CartLine) {
	await changeCart((state) => ({
		...state,
		lines: addCartLine(state.lines, line),
	}));
	// Something just added is meant to be bought: it comes in ticked.
	carrySkip(undefined, line.variantId);
}
/**
 * "Mua ngay" on a product page (owner 02/11/2026): this line at the chosen quantity becomes the only ticked line, so
 * checkout buys just it; the rest stays in the cart, unticked, for later.
 */
export async function buyNow(value: CartLine) {
	let ids: string[] = [];
	await changeCart((state) => {
		const lines = setCartLine(state.lines, value);
		ids = lines.map((l) => l.variantId);
		return { ...state, lines };
	});
	setSkipped(
		ids.filter((id) => id !== value.variantId),
		true,
		ids,
	);
	carrySkip(undefined, value.variantId);
}
/**
 * "Mua ngay" on a home look (owner 03/11/2026): the same as buyNow for each chosen piece (one of each), and these
 * pieces become the only ticked lines, so checkout buys just the look.
 */
export async function buyNowAll(values: CartLine[]) {
	let ids: string[] = [];
	await changeCart((state) => {
		const lines = values.reduce((all, v) => setCartLine(all, v), state.lines);
		ids = lines.map((l) => l.variantId);
		return { ...state, lines };
	});
	const picked = new Set(values.map((v) => v.variantId));
	setSkipped(
		ids.filter((id) => !picked.has(id)),
		true,
		ids,
	);
	for (const v of values) carrySkip(undefined, v.variantId);
}
export function useCart() {
	const raw = useSyncExternalStore(subscribe, snapshot, () => "");
	return useMemo(() => parseCart(raw), [raw]);
}
export async function replaceInCart(
	expected: CartLine,
	replacement: CartLine,
	available: number,
) {
	await changeCart((state) => ({
		...state,
		lines: replaceCartLine(state.lines, expected, replacement, available),
	}));
	if (replacement.variantId !== expected.variantId)
		carrySkip(expected.variantId, replacement.variantId);
}
export function confirmRemoveFromCart(expected: CartLine) {
	return confirmRemoveManyFromCart([expected]);
}
/** "Xóa đã chọn": all lines or none, in one write (a line changed in another tab stops the whole removal). */
export function confirmRemoveManyFromCart(expected: CartLine[]) {
	return changeCart((state) => ({
		...state,
		lines: expected.reduce(
			(lines, line) => removeCartLineChecked(lines, line),
			state.lines,
		),
	}));
}
/** "Hoàn tác" after a remove: the line goes back where it was (merged if the same SKU was added again meanwhile). */
export function restoreToCart(line: CartLine, index: number) {
	return restoreManyToCart([{ line, index }]);
}
/** Undo of a removal of one or several lines (lowest index first), in one write. */
export function restoreManyToCart(items: { line: CartLine; index: number }[]) {
	return changeCart((state) => ({
		...state,
		lines: [...items]
			.sort((a, b) => a.index - b.index)
			.reduce((lines, { line, index }) => {
				const merged = addCartLine(lines, line);
				if (lines.some((l) => l.variantId === line.variantId)) return merged;
				const restored = merged.filter((l) => l.variantId !== line.variantId);
				restored.splice(Math.min(index, restored.length), 0, line);
				return restored;
			}, state.lines),
	}));
}
// A draft decrement may remain above stock; checkout stays blocked until resolved.
export function reduceInCart(expected: CartLine) {
	return changeCart((state) => ({
		...state,
		lines: reduceCartLine(state.lines, expected),
	}));
}
export function applyPurchaseToCart(orderRef: string, lines: CartLine[]) {
	return changeCart((state) =>
		applyPurchasedLines(
			state,
			orderRef,
			lines,
			!!localStorage.getItem("elimaz-applied-" + orderRef),
		),
	);
}
