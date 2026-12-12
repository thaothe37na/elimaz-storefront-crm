/**
 * Job openings on /tuyen-dung (approved careers page 2026-10-23). Filled in by ELIMAZ: while the list is empty the
 * page says no role is open and keeps the "send your CV" block. Nothing here is invented.
 */
export type Opening = {
	title: string;
	team: (typeof teams)[number];
	location: string;
	type: string;
	duties: string[];
	requirements: string[];
	benefits: string[];
};
export const teams = [
	"Bán hàng & CSKH",
	"Thiết kế & Sản phẩm",
	"Marketing & Nội dung",
	"Kho & Vận hành",
] as const;
export const openings: Opening[] = [];
