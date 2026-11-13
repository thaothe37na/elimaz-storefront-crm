import { slugify } from "../text";

/**
 * The shareable page of one "Hôm nay mặc gì?" look (owner 13/11, asked by staff: "phối set như này, kick vào nó ra
 * link nguyên set đấy"): /bo-phoi/<occasion>-<first 8 hex of its id>. Like campaign links, the name part is for people
 * and the id part finds the look, so a link already sent keeps working after staff rename the occasion.
 */
export const LOOK_KEY_LENGTH = 8;
export const lookKey = (id: string) =>
	id.replace(/-/g, "").slice(0, LOOK_KEY_LENGTH).toLowerCase();
export const lookSlug = (l: { id: string; name: string }) =>
	[slugify(l.name, 60), lookKey(l.id)].filter(Boolean).join("-");
export const lookPath = (l: { id: string; name: string }) =>
	"/bo-phoi/" + lookSlug(l);
/** The id part of a look link, or null when the URL part is not one. */
export function lookKeyOf(slug: string) {
	const key = decodeURIComponent(slug).split("-").pop()?.toLowerCase() ?? "";
	return new RegExp(`^[0-9a-f]{${LOOK_KEY_LENGTH}}$`).test(key) ? key : null;
}
