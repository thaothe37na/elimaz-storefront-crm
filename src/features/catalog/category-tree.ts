import type { Category } from "../commerce/contracts";

/** A sub-category; `soon` = created in the CRM with nothing on sale yet ("Sắp ra mắt", not a link). */
export type CategoryChild = Category & { soon?: boolean };
export type CategoryNode = Category & { children: CategoryChild[] };
/**
 * Top-level categories in the CRM's order, each with its sub-categories (CRM "Danh mục cha", e.g. Áo nữ → Sơ mi nữ).
 * Menus pass the upcoming categories too, so a parent shows every sub-category the CRM has under it (Quần nữ → Quần dài
 * nữ, and Quần short nữ marked "Sắp ra mắt") and matches the CRM.
 */
export function categoryTree(
	categories: Category[],
	upcoming: Category[] = [],
): CategoryNode[] {
	const ids = new Set(categories.map((c) => c.id));
	return categories
		.filter((c) => !c.parentId || !ids.has(c.parentId))
		.map((root) => ({
			...root,
			children: [
				...categories.filter((c) => c.parentId === root.id),
				...upcoming
					.filter((c) => c.parentId === root.id)
					.map((c) => ({ ...c, soon: true })),
			],
		}));
}
/** Upcoming categories not already shown under a parent: the "Sắp ra mắt" list (Đồ lót nữ, Phụ kiện…). */
export function upcomingTopLevel(categories: Category[], upcoming: Category[]) {
	const shown = new Set(categories.map((c) => c.id));
	return upcoming.filter((c) => !c.parentId || !shown.has(c.parentId));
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
