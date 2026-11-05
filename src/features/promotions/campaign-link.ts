import { slugify } from "../text";

/**
 * The shareable page of one discount campaign (owner 05/11: "mỗi chương trình 1 link riêng … để t gửi copy cho
 * khách"): /uu-dai/<name>-<first 8 hex of its id>. The name part is for people; the id part finds the campaign, so a
 * link already sent keeps working after staff rename the campaign (the page redirects to the new name).
 */
export const CAMPAIGN_KEY_LENGTH = 8;
export const campaignKey = (id: string) =>
	id.replace(/-/g, "").slice(0, CAMPAIGN_KEY_LENGTH).toLowerCase();
export const campaignSlug = (c: { id: string; name: string }) =>
	[slugify(c.name, 60), campaignKey(c.id)].filter(Boolean).join("-");
export const campaignPath = (c: { id: string; name: string }) =>
	"/uu-dai/" + campaignSlug(c);
/** The id part of a campaign link, or null when the URL part is not one. */
export function campaignKeyOf(slug: string) {
	const key = decodeURIComponent(slug).split("-").pop()?.toLowerCase() ?? "";
	return new RegExp(`^[0-9a-f]{${CAMPAIGN_KEY_LENGTH}}$`).test(key)
		? key
		: null;
}
