/**
 * The product code shown on the "Mã" line, from Nhanh's code or the code at the start of the name
 * ("EA26.150 SM DÀI TAY CỔ ĐỨC" → "EA26.150"). Names themselves are shown exactly as in Nhanh (owner 28/10).
 */
const codePrefix = /^\s*(E[A-Z]{0,3})\s?(\d{2})\.?(\d{3})\s*[-–:]?\s*/i;
export function productCode(name: string, code?: string | null) {
	const fromCode = code?.trim().replace(/\s+/g, "");
	const m = name.match(codePrefix);
	const derived = m ? `${m[1]}${m[2]}.${m[3]}` : undefined;
	const raw = fromCode || derived;
	if (!raw) return undefined;
	const n = raw.toUpperCase().match(/^(E[A-Z]{0,3})(\d{2})\.?(\d{3})$/);
	return n ? `${n[1]}${n[2]}.${n[3]}` : raw.toUpperCase();
}
