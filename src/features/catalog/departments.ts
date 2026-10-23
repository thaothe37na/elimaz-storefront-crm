/**
 * Shop departments from the owner's brief (2026-10-23), in shelf order. Nhanh categories stay the source of truth:
 * each one is shown under the department its name matches, so renaming "Áo" to "Sơ mi nữ" in Nhanh changes nothing
 * here. A department with no category on sale yet is listed as "Sắp ra mắt".
 */
export type Department = {
	key: string;
	label: string;
	note: string;
	match: (name: string) => boolean;
	/** Words shoppers type for this department (folded, no accents); search treats them as part of every product in it. */
	aliases: string;
};
const has =
	(...words: string[]) =>
	(name: string) =>
		words.some((w) => name.includes(w));
export const departments: Department[] = [
	{
		key: "shirts",
		aliases: "ao so mi somi aosomi blouse",
		label: "Sơ mi nữ",
		note: "Mẫu mới mỗi tuần",
		match: (n) => n === "áo" || has("sơ mi")(n),
	},
	{
		key: "trousers",
		aliases: "quan au quan tay quan cong so quan dai quan ong suong",
		label: "Quần dài nữ",
		note: "Mặc quanh năm, nhiều màu",
		match: (n) => n === "quần" || has("quần dài", "quần âu", "quần suông")(n),
	},
	{
		key: "skirts",
		aliases: "chan vay vay juyp",
		label: "Chân váy nữ",
		note: "Chất liệu dễ mặc mỗi ngày",
		match: has("chân váy"),
	},
	{
		key: "dresses",
		aliases: "dam vay lien vay dam cong so",
		label: "Đầm công sở",
		note: "Một món là đủ đi làm",
		match: has("đầm", "váy liền"),
	},
	{
		key: "homewear",
		aliases: "do ngu do mac nha do bo pijama pyjama",
		label: "Đồ mặc nhà & đồ ngủ",
		note: "Thoải mái ở nhà",
		match: has("ngủ", "mặc nhà"),
	},
	{
		key: "underwear",
		aliases: "do lot noi y",
		label: "Đồ lót nữ",
		note: "Sắp ra mắt",
		match: has("đồ lót", "nội y"),
	},
	{
		key: "shorts",
		aliases: "quan short quan sooc quan dui",
		label: "Quần short nữ",
		note: "Sắp ra mắt",
		match: has("short", "quần đùi"),
	},
	{
		key: "vest",
		aliases: "ao vest blazer ao khoac",
		label: "Áo vest nữ",
		note: "Sắp ra mắt",
		match: has("vest", "blazer"),
	},
	{
		key: "accessories",
		aliases: "phu kien that lung giay dep tui",
		label: "Phụ kiện thời trang",
		note: "Thắt lưng · Giày · Dép",
		match: has("phụ kiện", "thắt lưng", "giày", "dép"),
	},
];
const fold = (s: string) => s.trim().toLowerCase().normalize("NFC");
export function departmentOf(categoryName: string) {
	const name = fold(categoryName);
	return departments.find((d) => d.match(name));
}
/** Categories as shoppers see them: department label and order; unmatched Nhanh categories follow with their own name. */
export function shelve<T extends { name: string }>(categories: T[]) {
	const rank = (c: T) => {
		const at = departments.indexOf(departmentOf(c.name) as Department);
		return at < 0 ? departments.length : at;
	};
	return [...categories]
		.sort((a, b) => rank(a) - rank(b))
		.map((c) => ({ ...c, name: departmentOf(c.name)?.label ?? c.name }));
}
/** Departments with no category on sale yet, shown as "Sắp ra mắt" tiles. */
export function comingSoon(categories: { name: string }[]) {
	const live = new Set(categories.map((c) => departmentOf(c.name)?.key));
	return departments.filter((d) => !live.has(d.key));
}
