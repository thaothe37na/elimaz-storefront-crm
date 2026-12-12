/**
 * What this shopper searched lately, kept only in her own browser (no account, nothing sent anywhere): the search
 * panel offers it again first. Storage can be missing or blocked (private mode); then the list is simply empty.
 */
const KEY = "elimaz-recent-search-v1";
const MAX = 6;
export function recentSearches(): string[] {
	try {
		const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(list)
			? list.filter((q): q is string => typeof q === "string").slice(0, MAX)
			: [];
	} catch {
		return [];
	}
}
export function rememberSearch(query: string) {
	const q = query.replace(/\s+/g, " ").trim().slice(0, 60);
	if (!q) return;
	try {
		const lower = q.toLocaleLowerCase("vi");
		const list = recentSearches().filter(
			(x) => x.toLocaleLowerCase("vi") !== lower,
		);
		localStorage.setItem(KEY, JSON.stringify([q, ...list].slice(0, MAX)));
	} catch {
		/* storage blocked: nothing to remember */
	}
}
export function forgetSearches() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		/* storage blocked */
	}
}
