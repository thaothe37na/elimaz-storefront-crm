import type { ReviewSummary } from "./store";

/**
 * Sample reviews for client demos (owner 07/11/2026): every product gets a few 5/4/3-star reviews so a demo shows how
 * the reviews block, the stars under the title and the fit line look. On only with DEMO_REVIEWS=1, and always marked
 * as samples on the page (demo: true → "Đánh giá minh hoạ", no "Đã mua hàng"), so nobody takes them for real buyers.
 * The same product always gets the same reviews (seeded by its slug).
 */
export function demoReviewsEnabled(
	env: Record<string, string | undefined> = process.env,
) {
	return env.DEMO_REVIEWS === "1";
}

const NAMES = [
	"Lan Anh",
	"Thu Hà",
	"Minh Thư",
	"Ngọc Mai",
	"Phương Linh",
	"Hồng Nhung",
	"Khánh Vy",
	"Thanh Hương",
	"Bảo Ngọc",
	"Diệu Linh",
	"Quỳnh Trang",
	"Hải Yến",
];
const BODIES: Record<number, string[]> = {
	5: [
		"Vải mát, mặc đi làm cả ngày không nhăn. Form đúng như ảnh, sẽ mua thêm màu khác.",
		"Đường may chắc, màu ngoài đẹp hơn ảnh. Giao nhanh, đóng gói cẩn thận.",
		"Mặc lên tôn dáng lắm, đồng nghiệp hỏi mua ở đâu. Rất hài lòng.",
		"Chất vải dày dặn vừa phải, không bị lộ. Size tư vấn chuẩn.",
		"Mua lần hai rồi, chất lượng vẫn ổn định. Giá hợp lý cho đồ công sở.",
	],
	4: [
		"Áo đẹp, vải ổn. Tay hơi dài một chút so với mình nhưng vẫn mặc được.",
		"Màu đúng ảnh, form đẹp. Giao hơi lâu hơn dự kiến một ngày.",
		"Chất vải mềm, mặc thoải mái. Giặt lần đầu hơi ra màu nhẹ.",
		"Kiểu dáng thanh lịch, hợp đi làm. Eo hơi rộng với mình một chút.",
	],
	3: [
		"Mẫu đẹp nhưng vải mỏng hơn mình nghĩ, nên mặc thêm áo lót màu da.",
		"Size M hơi chật vai, nên lấy lên một size. Màu thì đẹp.",
	],
};
const SIZES = ["S", "M", "L", "XL"];

/** Small deterministic generator, so a reload or another device shows the same reviews. */
function seeded(text: string) {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return () => {
		h = Math.imul(h ^ (h >>> 15), 2246822507);
		h = Math.imul(h ^ (h >>> 13), 3266489909);
		h ^= h >>> 16;
		return (h >>> 0) / 4294967296;
	};
}

export function demoReviewSummary(
	slug: string,
	variants: { color: string; size: string }[] = [],
	now = Date.now(),
): ReviewSummary {
	const rnd = seeded(slug);
	const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];
	const count = 3 + Math.floor(rnd() * 6); // 3–8 reviews
	const reviews: ReviewSummary["reviews"] = [];
	const fit = { SMALL: 0, TRUE: 0, LARGE: 0 };
	for (let i = 0; i < count; i++) {
		const r = rnd();
		const rating = r < 0.6 ? 5 : r < 0.88 ? 4 : 3; // mostly 5, some 4, a few 3
		const f = rnd();
		const fitVote = f < 0.72 ? "TRUE" : f < 0.86 ? "SMALL" : "LARGE";
		fit[fitVote]++;
		// A colour and size this product really has; generic sizes when the catalogue gives none.
		const v = variants.length
			? pick(variants)
			: { color: "", size: pick(SIZES) };
		reviews.push({
			id: `demo-${slug}-${i}`,
			slug,
			rating,
			fit: fitVote,
			size: v.size,
			color: v.color,
			heightCm: 150 + Math.floor(rnd() * 18),
			weightKg: 43 + Math.floor(rnd() * 16),
			body: pick(BODIES[rating]),
			authorName: pick(NAMES),
			createdAt: new Date(
				now - Math.floor((i * 4 + rnd() * 4 + 1) * 86400000),
			).toISOString(),
		});
	}
	return {
		demo: true,
		count,
		average:
			Math.round((reviews.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10,
		fit,
		reviews,
	};
}
