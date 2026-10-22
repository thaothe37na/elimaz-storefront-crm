"use client";
import { useEffect, useSyncExternalStore } from "react";
/**
 * Wishlist (spec 22/Q02): guests keep product slug + one variant id in this browser;
 * signed-in customers keep it on the server and the local list is merged once.
 */
export type WishItem = { slug: string; variantId: string };
const KEY = "elimaz-wishlist-v1";
const empty: WishItem[] = [];
let items: WishItem[] = empty;
let mode: "unknown" | "local" | "account" = "unknown";
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
function emit(next: WishItem[]) {
	items = next;
	for (const l of listeners) l();
}
function readLocal(): WishItem[] {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(v)
			? v.filter(
					(x): x is WishItem =>
						typeof x?.slug === "string" && typeof x?.variantId === "string",
				)
			: [];
	} catch {
		return [];
	}
}
function writeLocal(next: WishItem[]) {
	try {
		localStorage.setItem(KEY, JSON.stringify(next.slice(0, 50)));
	} catch {
		/* Storage blocked: in-memory only for this visit. */
	}
}
async function api(path: string, init?: RequestInit) {
	const response = await fetch("/api/engagement/" + path, {
		...init,
		credentials: "same-origin",
		cache: "no-store",
		headers: init?.body ? { "Content-Type": "application/json" } : undefined,
	});
	if (response.status === 401) return null;
	if (!response.ok) throw new Error("WISHLIST_UNAVAILABLE");
	return ((await response.json()) as { data: WishItem[] }).data;
}
function load() {
	if (loading) return loading;
	loading = (async () => {
		const local = readLocal();
		emit(local);
		try {
			const server = await api("wishlist");
			if (server === null) {
				mode = "local";
				return;
			}
			mode = "account";
			const merged = local.length
				? await api("wishlist", { method: "POST", body: JSON.stringify(local) })
				: server;
			if (local.length) writeLocal([]);
			emit(merged ?? server);
		} catch {
			mode = "local";
		}
	})();
	return loading;
}
export async function toggleWishlist(item: WishItem) {
	await load();
	const has = items.some((x) => x.slug === item.slug);
	const optimistic = has
		? items.filter((x) => x.slug !== item.slug)
		: [item, ...items].slice(0, 50);
	const previous = items;
	emit(optimistic);
	if (mode !== "account") {
		writeLocal(optimistic);
		return !has;
	}
	try {
		const next = has
			? await api("wishlist/" + encodeURIComponent(item.slug), {
					method: "DELETE",
				})
			: await api("wishlist", { method: "POST", body: JSON.stringify(item) });
		if (next) emit(next);
		return !has;
	} catch {
		emit(previous);
		throw new Error("WISHLIST_UNAVAILABLE");
	}
}
export function useWishlist() {
	useEffect(() => {
		void load();
	}, []);
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => items,
		() => empty,
	);
}
