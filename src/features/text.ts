/**
 * Vietnamese text helpers shared by the server and the browser. Shop data and shoppers carry both composed and
 * decomposed forms ("ổ" as one code point or "o" + marks), so every comparison goes through one of these.
 */

/** Case-insensitive, accents kept: "  Cổ Đức " → "cổ đức". For matching names staff type in the CRM. */
export const lowerVi = (s: string) =>
	s.normalize("NFC").trim().toLocaleLowerCase("vi");

/** Accents and đ/Đ removed, lower case: "Đà Nẵng" → "da nang". For search the way shoppers type. */
export const stripAccents = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();

/** URL part: "Sơ mi cổ đức" → "so-mi-co-duc". Product slugs depend on it; changing it breaks links. */
export const slugify = (s: string, max = 80) =>
	stripAccents(s)
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, max);
