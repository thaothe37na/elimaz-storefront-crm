/**
 * Hints per kind of garment, matched on the category name staff give in Nhanh (names, order and which categories
 * exist all come from Nhanh). Used for the menu note, search synonyms and the size-guide measuring steps; a
 * category that matches nothing simply gets none of these.
 */
export type Department = {
	key: string;
	note: string;
	match: (name: string) => boolean;
	/** Words shoppers type for this kind (folded, no accents); search treats them as part of every product in it. */
	aliases: string;
};
const has =
	(...words: string[]) =>
	(name: string) =>
		words.some((w) => name.includes(w));
export const departments: Department[] = [
	{
		key: "shirts",
		note: "Mẫu mới mỗi tuần",
		match: (n) => n === "áo" || has("sơ mi")(n),
		aliases: "ao so mi somi aosomi blouse",
	},
	{
		key: "shorts",
		note: "Mặc thoải mái",
		match: has("short", "quần đùi"),
		aliases: "quan short quan sooc quan dui",
	},
	{
		key: "trousers",
		note: "Mặc quanh năm, nhiều màu",
		match: (n) => n === "quần" || has("quần dài", "quần âu", "quần suông")(n),
		aliases: "quan au quan tay quan cong so quan dai quan ong suong",
	},
	{
		key: "skirts",
		note: "Chất liệu dễ mặc mỗi ngày",
		match: has("chân váy"),
		aliases: "chan vay vay juyp",
	},
	{
		key: "dresses",
		note: "Một món là đủ đi làm",
		match: has("đầm", "váy liền"),
		aliases: "dam vay lien vay dam cong so",
	},
	{
		key: "homewear",
		note: "Thoải mái ở nhà",
		match: has("ngủ", "mặc nhà"),
		aliases: "do ngu do mac nha do bo pijama pyjama",
	},
	{
		key: "underwear",
		note: "Mềm mại mỗi ngày",
		match: has("đồ lót", "nội y"),
		aliases: "do lot noi y",
	},
	{
		key: "vest",
		note: "Chỉn chu khi cần",
		match: has("vest", "blazer"),
		aliases: "ao vest blazer ao khoac",
	},
	{
		key: "accessories",
		note: "Thắt lưng · Giày · Dép",
		match: has("phụ kiện", "thắt lưng", "giày", "dép"),
		aliases: "phu kien that lung giay dep tui",
	},
];
const fold = (s: string) => s.trim().toLowerCase().normalize("NFC");
export function departmentOf(categoryName: string) {
	const name = fold(categoryName);
	return departments.find((d) => d.match(name));
}
