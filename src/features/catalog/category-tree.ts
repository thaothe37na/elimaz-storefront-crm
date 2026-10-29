import type { Category } from "../commerce/contracts";

export type CategoryNode = Category & { children: Category[] };
/** Top-level categories in Nhanh's order, each with its sub-categories (Nhanh "Danh mục cha", e.g. Áo nữ → Sơ mi nữ). */
export function categoryTree(categories: Category[]): CategoryNode[] {
	const ids = new Set(categories.map((c) => c.id));
	return categories
		.filter((c) => !c.parentId || !ids.has(c.parentId))
		.map((root) => ({
			...root,
			children: categories.filter((c) => c.parentId === root.id),
		}));
}
/** A category and everything under it: what its page lists (Áo nữ shows Sơ mi nữ and Polo). */
export function categoryScope(categories: Category[], id: string) {
	const scope = new Set([id]);
	for (let grew = true; grew; ) {
		grew = false;
		for (const c of categories)
			if (c.parentId && scope.has(c.parentId) && !scope.has(c.id)) {
				scope.add(c.id);
				grew = true;
			}
	}
	return scope;
}
