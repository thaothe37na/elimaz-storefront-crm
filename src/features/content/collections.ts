// Current approved-updates.js uCollections, including later overrides to the base prototype.
export const collections = [
	{
		slug: "cong-so",
		title: "Công sở mỗi ngày",
		description: "Sơ mi và chân váy cho những lựa chọn chỉn chu.",
		productSlugs: ["so-mi-co-duc-dai-tay", "chan-vay-chu-a-xoe"],
		groups: [["sơ mi", "cổ đức"], ["chân váy"]],
		copy: "Một gợi ý bắt đầu từ sơ mi cổ đức và chân váy chữ A. Bạn chọn màu và kích cỡ riêng ở từng thiết kế.",
	},
	{
		slug: "gam-nhe",
		title: "Gam màu nhẹ nhàng",
		description: "Sơ mi cổ sen cùng quần suông.",
		productSlugs: ["so-mi-co-sen-mau-be", "quan-suong-khoa-suon"],
		groups: [["sơ mi", "cổ sen"], ["quần"]],
		copy: "Khám phá hai thiết kế trong nhóm gợi ý của ELIMAZ. Ảnh dưới đây là ảnh từng sản phẩm, giúp bạn tự lựa chọn cách kết hợp.",
	},
	{
		slug: "thanh-lich",
		title: "Nét thanh lịch thường ngày",
		description: "Những lựa chọn áo và chân váy khác trong tủ đồ.",
		productSlugs: ["so-mi-co-duc-mau-nau", "chan-vay-dang-dai-cap-cao"],
		groups: [
			["sơ mi", "phối"],
			["sơ mi", "chấm bi"],
			["chân váy", "dáng dài"],
		],
		copy: "Gợi ý kết hợp từ danh mục hiện có. Mỗi món được chọn và thêm vào giỏ riêng, không tự áp giá mua theo bộ.",
	},
];

type Collection = (typeof collections)[number];
type Named = { slug: string; name: string; mediaStatus?: string };
const fold = (s: string) => s.normalize("NFC").toLocaleLowerCase("vi");

/**
 * Products of a collection: the curated fixture slugs when they exist, otherwise products picked by name from
 * the live Nhanh catalog (each group's words must all appear), so new Nhanh products join the right group.
 * `perGroup` products per group, photo-ready first, no duplicates.
 */
export function collectionProducts<T extends Named>(
	collection: Collection,
	all: T[],
	perGroup = 1,
): T[] {
	const curated = collection.productSlugs.flatMap((slug) =>
		all.filter((p) => p.slug === slug),
	);
	if (curated.length) return curated;
	const ready = [...all].sort(
		(a, b) =>
			Number(b.mediaStatus === "AVAILABLE") -
			Number(a.mediaStatus === "AVAILABLE"),
	);
	const picked: T[] = [];
	for (const words of collection.groups) {
		const hits = ready.filter(
			(p) =>
				!picked.includes(p) &&
				words.every((w) => fold(p.name).includes(fold(w))),
		);
		picked.push(...hits.slice(0, perGroup));
	}
	return picked;
}
