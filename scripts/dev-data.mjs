// Usage: npm run dev:data [-- https://elimaz.com]
// Local development with the real shop (owner 29/10): saves what the website shows publicly (products, prices, stock,
// photos, categories) to .dev-data/catalog.json for `npm run dev:live`, and on first run fills the home with sample
// "Hôm nay mặc gì?" occasions and banners like the live site. Reads public pages only: no Nhanh access, no customer data.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, ".dev-data");
const origin = (process.argv[2] ?? "https://elimaz.com").replace(/\/$/, "");
async function get(path) {
	const response = await fetch(origin + "/commerce/v1/" + path, {
		headers: { accept: "application/json" },
	});
	if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
	return (await response.json()).data;
}
const products = [];
let cursor;
do {
	const page = await get(
		"catalog?" +
			new URLSearchParams({ size: "100", ...(cursor ? { cursor } : {}) }),
	);
	products.push(...page.items);
	cursor = page.next ?? undefined;
} while (cursor);
const categories = await get("categories");
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
writeFileSync(
	join(dataDir, "catalog.json"),
	JSON.stringify({ takenAt: new Date().toISOString(), origin, products, categories }),
);
console.log(
	`Đã lưu ${products.length} sản phẩm, ${categories.length} danh mục từ ${origin} vào .dev-data/catalog.json`,
);

// Sample home content, only when this dev data has none yet (staff edits in the local admin are kept).
const jiti = createJiti(import.meta.url);
const { lookSnapshot, saveLooks } = await jiti.import(
	"../src/server/looks/store.ts",
);
const { bannerSnapshot, saveBanners } = await jiti.import(
	"../src/server/banners/store.ts",
);
if (bannerSnapshot(dataDir).banners === null) {
	saveBanners(
		dataDir,
		{
			revision: 0,
			banners: [
				{ id: "5d1f6a1e-0b6e-4d4f-9a35-1c2b3d4e5f60", enabled: true, kind: "trending" },
				{ id: "5d1f6a1e-0b6e-4d4f-9a35-1c2b3d4e5f61", enabled: true, kind: "new" },
			],
		},
		"dev-data",
	);
	console.log("Đã tạo 2 banner mẫu (Bán chạy, Hàng mới).");
}
if (lookSnapshot(dataDir).looks === null) {
	// The live sample occasions of 29/10: product, colour, and the photo (by file name) with where each dot sits.
	const plan = [
		["Đi làm ngày thường", "", [["nhanh-model-1727", "TRẮNG", 50, 30], ["nhanh-model-812", "ĐEN", 52, 66]], "QUAN-SUONG-DEN"],
		["Họp quan trọng", "Set bộ đen áo cổ vuông, quần suông", [["nhanh-model-2222", "ĐEN", 50, 42]], "SET-BO-DEN-XXL-2"],
		["Đứng lớp cả ngày", "", [["nhanh-model-2081", "TRẮNG", 46, 32], ["nhanh-model-730", "ĐEN", 48, 72]], "CO-SEN-TRANG-S.jpg"],
		["Hẹn sau giờ làm", "", [["nhanh-model-2183", "HỒNG", 62, 36], ["nhanh-model-2167", "ĐEN", 66, 70]], "HONG-M-1"],
		["Cuối tuần ở nhà", "", [["nhanh-model-2210", "TRẮNG", 50, 40]], "TRANG-S-1"],
	];
	const looks = plan.flatMap(([name, title, pieces, photoName], i) => {
		const found = pieces.map(([id]) => products.find((p) => p.id === id));
		if (found.some((p) => !p)) return [];
		const photo = found
			.flatMap((p, k) => p.galleryByColor[pieces[k][1]] ?? [])
			.find((img) => img.url.includes(photoName));
		if (!photo) return [];
		return [
			{
				id: `7c0e5b2a-1d3f-4e6a-8b9c-0d1e2f3a4b${String(50 + i)}`,
				enabled: true,
				name,
				title,
				items: pieces.map(([productId, color, x, y]) => ({ productId, color, x, y })),
				photo: photo.url,
				categoryIds: [],
				modelSize: "",
			},
		];
	});
	if (looks.length) {
		saveLooks(dataDir, { revision: 0, looks }, "dev-data");
		console.log(`Đã tạo ${looks.length} dịp mẫu cho "Hôm nay mặc gì?".`);
	}
}
