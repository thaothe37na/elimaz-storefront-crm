/**
 * Customer-facing names from Nhanh's internal ones (owner decision 22/10):
 * "EA26.150 SM DÀI TAY CỔ ĐỨC" → "Sơ mi dài tay cổ đức", code "EA26.150".
 * Only expands the shop's known abbreviations; everything else keeps its words in sentence case.
 */
const codePrefix = /^\s*(E[A-Z]{0,3})\s?(\d{2})\.?(\d{3})\s*[-–:]?\s*/i;
const abbreviations: Record<string, string> = { sm: "sơ mi", cv: "chân váy" };
export function productCode(name: string, code?: string | null) {
	const fromCode = code?.trim().replace(/\s+/g, "");
	const m = name.match(codePrefix);
	const derived = m ? `${m[1]}${m[2]}.${m[3]}` : undefined;
	const raw = fromCode || derived;
	if (!raw) return undefined;
	const n = raw.toUpperCase().match(/^(E[A-Z]{0,3})(\d{2})\.?(\d{3})$/);
	return n ? `${n[1]}${n[2]}.${n[3]}` : raw.toUpperCase();
}
export function productDisplayName(name: string) {
	const rest = name.replace(codePrefix, "").trim();
	if (!rest) return name.trim();
	// Names already written in sentence case by the shop stay as they are.
	if (rest !== rest.toLocaleUpperCase("vi")) return rest;
	const words = rest
		.split(/\s+/)
		.map((w) => {
			const lower = w.toLocaleLowerCase("vi");
			// Single letters are shapes ("chữ A", "dáng A"): keep them upper case.
			return abbreviations[lower] ?? (/^\p{L}$/u.test(w) ? w : lower);
		})
		.join(" ");
	return words.charAt(0).toLocaleUpperCase("vi") + words.slice(1);
}
