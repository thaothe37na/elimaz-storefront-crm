import { z } from "zod";

const line = z.strictObject({
	variantId: z.string().min(1).max(80),
	quantity: z.number().int().min(1).max(20),
});
const stored = z.strictObject({
	version: z.literal(1),
	lines: z.array(line).max(30),
	appliedOrders: z.array(z.string().min(1).max(100)).max(10000).default([]),
});
export type CartLine = z.infer<typeof line>;
export function parseCartState(raw: string | null) {
	const state = stored.parse(raw ? JSON.parse(raw) : { version: 1, lines: [] });
	if (new Set(state.lines.map((l) => l.variantId)).size !== state.lines.length)
		throw new Error("INVALID_CART");
	return state;
}
export type CartState = ReturnType<typeof parseCartState>;
/** What writers start from: an unreadable saved cart already shows as empty, so a write replaces it instead of failing forever. */
export function writableCartState(raw: string | null): CartState {
	try {
		return parseCartState(raw);
	} catch {
		return parseCartState(null);
	}
}
export function parseCart(raw: string | null): CartLine[] {
	try {
		return parseCartState(raw).lines;
	} catch {
		return [];
	}
}
export function applyPurchasedLines(
	state: CartState,
	orderRef: string,
	purchased: { variantId: string; quantity: number }[],
	alreadyApplied = false,
): CartState {
	z.string().min(1).max(100).parse(orderRef);
	if (state.appliedOrders.includes(orderRef)) return state;
	const bought = z
		.array(
			z.object({
				variantId: line.shape.variantId,
				quantity: z.number().int().safe().positive(),
			}),
		)
		.max(30)
		.parse(purchased);
	const totals = new Map<string, number>();
	for (const item of bought) {
		const count = (totals.get(item.variantId) ?? 0) + item.quantity;
		if (!Number.isSafeInteger(count)) throw new Error("INVALID_QUANTITY");
		totals.set(item.variantId, count);
	}
	const lines = alreadyApplied
		? state.lines
		: state.lines.flatMap((item) => {
				const quantity = item.quantity - (totals.get(item.variantId) ?? 0);
				return quantity > 0 ? [{ ...item, quantity }] : [];
			});
	return stored.parse({
		...state,
		lines,
		appliedOrders: [...state.appliedOrders, orderRef],
	});
}
export function addCartLine(lines: CartLine[], value: CartLine) {
	const next = line.parse(value),
		old = lines.find((l) => l.variantId === next.variantId);
	return stored.parse({
		version: 1,
		lines: old
			? lines.map((l) =>
					l === old ? { ...l, quantity: l.quantity + next.quantity } : l,
				)
			: [...lines, next],
	}).lines;
}
/** "Mua ngay": the line at exactly this quantity (not added to what was there), keeping its place in the cart. */
export function setCartLine(lines: CartLine[], value: CartLine) {
	const next = line.parse(value);
	return stored.parse({
		version: 1,
		lines: lines.some((l) => l.variantId === next.variantId)
			? lines.map((l) => (l.variantId === next.variantId ? next : l))
			: [...lines, next],
	}).lines;
}
export function removeCartLine(lines: CartLine[], variantId: string) {
	return lines.filter((l) => l.variantId !== variantId);
}
function expectedLine(lines: CartLine[], expected: CartLine) {
	const old = lines.find((l) => l.variantId === expected.variantId);
	if (!old || old.quantity !== expected.quantity)
		throw new Error("CART_CHANGED");
	return old;
}
export function replaceCartLine(
	lines: CartLine[],
	expected: CartLine,
	replacement: CartLine,
	available: number,
) {
	stored.parse({ version: 1, lines });
	expectedLine(lines, expected);
	const next = line.parse(replacement);
	const existing =
		next.variantId === expected.variantId
			? 0
			: (lines.find((l) => l.variantId === next.variantId)?.quantity ?? 0);
	if (!Number.isSafeInteger(available) || available < existing + next.quantity)
		throw new Error("INSUFFICIENT_AVAILABLE");
	if (next.variantId === expected.variantId)
		return stored.parse({
			version: 1,
			lines: lines.map((l) => (l.variantId === expected.variantId ? next : l)),
		}).lines;
	const target = lines.find((l) => l.variantId === next.variantId);
	if (target)
		return stored.parse({
			version: 1,
			lines: lines
				.filter((l) => l.variantId !== expected.variantId)
				.map((l) =>
					l === target ? { ...l, quantity: l.quantity + next.quantity } : l,
				),
		}).lines;
	return stored.parse({
		version: 1,
		lines: lines.map((l) => (l.variantId === expected.variantId ? next : l)),
	}).lines;
}
export function removeCartLineChecked(lines: CartLine[], expected: CartLine) {
	expectedLine(lines, expected);
	return removeCartLine(lines, expected.variantId);
}
export function reduceCartLine(lines: CartLine[], expected: CartLine) {
	expectedLine(lines, expected);
	return stored.parse({
		version: 1,
		lines: lines.map((l) =>
			l.variantId === expected.variantId
				? { ...l, quantity: l.quantity - 1 }
				: l,
		),
	}).lines;
}
/** Products in the order, counted by model line ("2 sản phẩm" for 2 lines of 2 pieces each; owner 2026-10-24). */
export function itemsLabel(lines: unknown[]) {
	return `${lines.length} sản phẩm`;
}
