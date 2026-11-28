import type { CSSProperties } from "react";

/**
 * Swatch colour from a Vietnamese colour name as written in the CRM ("TRẮNG XANH", "HOA ĐỎ", "XANH THAN"…).
 * Two-word names win over single words; "đậm"/"nhạt" shade the colour before them; pattern words
 * (hoa, chấm, kẻ…) add a dotted overlay; two colours split the swatch. Unknown → neutral, never a guess.
 */
const compound: Record<string, string> = {
	"xanh than": "#1f2a44",
	// Owner 04/11: navy reads as the near-black navy of the garment, like "xanh than", not the generic blue.
	// "xanh lavy" is how several navy sets are typed in the CRM.
	"xanh navy": "#1f2a44",
	"xanh lavy": "#1f2a44",
	"xanh rêu": "#5b6b3a",
	"xanh cốm": "#9cc58a",
	"xanh ngọc": "#3aa29a",
	"xanh lá": "#4f8a4b",
	"xanh dương": "#3f6fa8",
	"xanh da trời": "#8cb8e0",
	"tím than": "#3b2a4f",
	"hồng sen": "#e0678f",
	"trắng kem": "#efe8d8",
};
const single: Record<string, string> = {
	đen: "#1c1c1c",
	trắng: "#f7f5f0",
	kem: "#efe8d8",
	be: "#d8c4a8",
	nude: "#e3c1a8",
	nâu: "#7a5338",
	vàng: "#e7c64b",
	cam: "#e48a3c",
	đỏ: "#b8302f",
	hồng: "#e9a3b5",
	sen: "#e0678f",
	tím: "#7d5a9e",
	xanh: "#4a78ad",
	ghi: "#8e8e8e",
	xám: "#8e8e8e",
	bạc: "#c7c7c7",
	rêu: "#5b6b3a",
	than: "#2b2b2b",
};
const patterns = new Set([
	"hoa",
	"chấm",
	"kẻ",
	"chữ",
	"bi",
	"lá",
	"sọc",
	"caro",
]);
function shade(hex: string, amount: number) {
	const n = Number.parseInt(hex.slice(1), 16);
	const mix = (c: number) =>
		Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
	const r = mix(n >> 16),
		g = mix((n >> 8) & 255),
		b = mix(n & 255);
	return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
export function parseColorName(name: string) {
	const words = name
		.normalize("NFC")
		.toLocaleLowerCase("vi")
		.split(/\s+/)
		.filter(Boolean);
	const colors: string[] = [];
	let pattern = false,
		multi = false;
	for (let i = 0; i < words.length; i++) {
		const pair = words[i] + " " + (words[i + 1] ?? "");
		if (pair === "sắc mầu" || pair === "sắc màu" || pair === "nhiều màu") {
			multi = true;
			i++;
			continue;
		}
		if (compound[pair]) {
			colors.push(compound[pair]);
			i++;
			continue;
		}
		const w = words[i];
		if (single[w]) colors.push(single[w]);
		else if (w === "đậm" && colors.length)
			colors[colors.length - 1] = shade(colors[colors.length - 1], -0.35);
		else if (w === "nhạt" && colors.length)
			colors[colors.length - 1] = shade(colors[colors.length - 1], 0.4);
		else if (patterns.has(w)) pattern = true;
	}
	return { colors: colors.slice(0, 2), pattern, multi };
}
export function swatchStyle(name: string): CSSProperties {
	const { colors, pattern, multi } = parseColorName(name);
	const base = multi
		? "conic-gradient(#e48a3c, #e7c64b, #4f8a4b, #4a78ad, #7d5a9e, #e9a3b5, #e48a3c)"
		: colors.length === 2
			? `linear-gradient(135deg, ${colors[0]} 50%, ${colors[1]} 50%)`
			: colors.length === 1
				? colors[0]
				: "#d9c7c1";
	const dots =
		"radial-gradient(circle at 30% 30%, rgba(255,255,255,.75) 0 14%, transparent 15%), radial-gradient(circle at 70% 65%, rgba(255,255,255,.75) 0 14%, transparent 15%)";
	return { background: pattern ? `${dots}, ${base}` : base };
}
/** "TRẮNG XANH" → "Trắng xanh"; names already in sentence case stay as they are. */
export function colorLabel(name: string) {
	if (name !== name.toLocaleUpperCase("vi")) return name;
	const lower = name.toLocaleLowerCase("vi");
	return lower.charAt(0).toLocaleUpperCase("vi") + lower.slice(1);
}

/**
 * Colours on a product card (owner 06/11, mockup "sửa lỗi rà soát", cách A): beside the quick bag a phone has room for
 * three cells, so a model with 4+ colours shows its first two and "+N" for the rest; up to three show them all.
 */
export function cardSwatches(colors: string[]) {
	return colors.length > 3
		? { shown: colors.slice(0, 2), more: colors.length - 2 }
		: { shown: colors, more: 0 };
}
