import { expect, it } from "vitest";
import {
	collectionProducts,
	collections,
} from "../src/features/content/collections";

const p = (slug: string, name: string, media = "AVAILABLE") => ({
	slug,
	name,
	mediaStatus: media,
});
const live = [
	p("ea26-149", "Sơ mi dài tay cổ sen"),
	p("ea26-150", "Sơ mi dài tay cổ đức"),
	p("ecv-002", "Chân váy chữ A xòe"),
	p("eq-001", "Quần suông khóa sườn"),
	p("ea26-090", "Sơ mi cộc tay cổ sen phối", "MISSING"),
	p("ea26-091", "Sơ mi chấm bi cổ phối 2 lớp"),
	p("ecv-003", "Chân váy dáng dài cạp cao 3 đĩa"),
];
const bySlug = (slug: string) =>
	collections.find((c) => c.slug === slug) ?? collections[0];

it("fills collections from live Nhanh names when the curated fixture slugs are absent", () => {
	expect(
		collectionProducts(bySlug("cong-so"), live).map((x) => x.slug),
	).toEqual(["ea26-150", "ecv-002"]);
	expect(
		collectionProducts(bySlug("gam-nhe"), live).map((x) => x.slug),
	).toEqual(["ea26-149", "eq-001"]);
	// Photo-ready products first, never the same product twice.
	expect(
		collectionProducts(bySlug("thanh-lich"), live).map((x) => x.slug),
	).toEqual(["ea26-091", "ecv-003"]);
});
it("keeps the curated fixture products when they exist", () => {
	const fixture = [
		p("so-mi-co-duc-dai-tay", "Sơ mi cổ đức dài tay"),
		p("chan-vay-chu-a-xoe", "Chân váy chữ A xòe"),
		...live,
	];
	expect(
		collectionProducts(bySlug("cong-so"), fixture).map((x) => x.slug),
	).toEqual(["so-mi-co-duc-dai-tay", "chan-vay-chu-a-xoe"]);
});
