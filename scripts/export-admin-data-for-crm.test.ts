// Task 466 (M5-54): the admin export for the CRM import reads the website's data folder only and maps Nhanh ids.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { setCheckoutPause } from "../src/server/admin/store";
import { saveBanners } from "../src/server/banners/store";
import { DEFAULT_GIFT_SETTINGS as SRC_DEFAULTS } from "../src/server/birthday/rules";
import { openBirthdays } from "../src/server/birthday/store";
import { saveCampaign, setCampaignState } from "../src/server/campaigns/store";
import { createFeedback } from "../src/server/feedback/store";
import { saveLooks } from "../src/server/looks/store";
import { saveCarrierSettings } from "../src/server/shipping/carrier-settings";
import {
	buildExport,
	copySqlite,
	DEFAULT_GIFT_SETTINGS,
	exportAdminData,
	parseArgs,
	readSources,
	type Sources,
} from "./export-admin-data-for-crm";

const P = (n: number) => `00000000-0000-4000-8001-00000000000${n}`;
const V1 = "00000000-0000-4000-8002-000000000001";
const IMG = (n: number) => String(n).repeat(32).slice(0, 32).replace(/[^a-f0-9]/g, "a");
const PHOTO = (model: number, n: number) => `https://pos.nvncdn.com/a/${model}-${n}.jpg`;
const VARIANT_PHOTO = "https://pos.nvncdn.com/v/1011.jpg";
const ZALO_SECRET = "zalo-access-SECRET-123";

/** crm-id-map.json as scripts/crm-id-map.ts writes it: Nhanh 101–105 matched, 106 not. */
const idMap = {
	version: 1,
	generatedAt: "2026-11-26T17:00:00.000Z",
	products: { "101": P(1), "102": P(2), "103": P(3), "104": P(4), "105": P(5) },
	variants: { "1011": V1 },
	productSlugs: { [P(1)]: "ao-so-mi-ea26-101" },
	variantProducts: { [V1]: P(1) },
	nhanhSlugs: {},
	unmatched: { products: [], variants: [] },
};

function seedNhanh(dir: string) {
	const db = new Database(join(dir, "nhanh.sqlite"));
	db.exec(`CREATE TABLE nhanh_models(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE nhanh_variants(id INTEGER PRIMARY KEY, model_id INTEGER NOT NULL, payload TEXT NOT NULL);
CREATE TABLE nhanh_categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER);
CREATE TABLE nhanh_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
	for (const id of [101, 102, 103, 104, 105, 106])
		db.prepare("INSERT INTO nhanh_models VALUES(?,?)").run(
			id,
			JSON.stringify({ name: `Áo ${id}`, code: `EA26.${id}`, images: [PHOTO(id, 0), PHOTO(id, 1)] }),
		);
	db.prepare("INSERT INTO nhanh_variants VALUES(?,?,?)").run(
		1011,
		101,
		JSON.stringify({ code: "EA26.101-S", images: [VARIANT_PHOTO] }),
	);
	db.prepare("INSERT INTO nhanh_variants VALUES(?,?,?)").run(1061, 106, JSON.stringify({ code: "X", images: [] }));
	db.prepare("INSERT INTO nhanh_categories VALUES(?,?,?)").run(1, "Áo", null);
	db.prepare("INSERT INTO nhanh_categories VALUES(?,?,?)").run(2, "Áo sơ mi", 1);
	db.prepare("INSERT INTO nhanh_categories VALUES(?,?,?)").run(3, "Váy", 0);
	db.close();
}

const PHONES = Array.from({ length: 30 }, (_, i) => `09${String(10000000 + i)}`);

/** Sample data made with the website's own stores: 3 campaigns, 8 banners (2 image), 10 looks, 20 feedback, 30 birthdays. */
async function dataDir() {
	const dir = await mkdtemp(join(tmpdir(), "elimaz-admin-export-data-"));
	seedNhanh(dir);
	const window = { startsAt: "2026-12-01T00:00:00.000Z", endsAt: "2026-12-31T00:00:00.000Z" };
	const all = saveCampaign(dir, { name: "Toàn shop 10%", scope: "all", targetIds: [], percent: 10, ...window }, "a@x");
	const some = saveCampaign(
		dir,
		{ name: "Hai mẫu", scope: "products", targetIds: ["nhanh-model-101", "nhanh-model-102"], percent: 20, ...window, allowCoupon: true },
		"a@x",
	);
	saveCampaign(dir, { name: "Sơ mi", scope: "categories", targetIds: ["nhanh-cat-2"], percent: 30, ...window, clearance: true }, "a@x");
	setCampaignState(dir, { id: some.id, revision: some.revision, state: "enabled", reason: "Mở đợt" }, "a@x");

	mkdirSync(join(dir, "banner-images"));
	for (const id of [IMG(1), IMG(2), IMG(3)]) {
		writeFileSync(join(dir, "banner-images", `${id}.webp`), `webp ${id}`);
		writeFileSync(join(dir, "banner-images", `${id}-s.webp`), `small ${id}`);
	}
	const banner = (n: number, extra: Record<string, unknown>) => ({
		id: `00000000-0000-4000-8003-00000000000${n}`,
		enabled: n % 2 === 0,
		...extra,
	});
	saveBanners(
		dir,
		{
			revision: 0,
			banners: [
				banner(1, { kind: "campaign", campaignId: some.id, productIds: ["nhanh-model-101"] }),
				banner(2, { kind: "campaign", campaignId: all.id, title: "Giảm toàn shop" }),
				banner(3, { kind: "trending" }),
				banner(4, { kind: "new", theme: "black" }),
				banner(5, { kind: "category", categoryId: "nhanh-cat-2", ...window }),
				banner(6, { kind: "image", image: { desktop: IMG(1) }, alt: "Sale 12.12", link: { kind: "product", id: "nhanh-model-103" } }),
				banner(7, { kind: "image", image: { desktop: IMG(2), mobile: IMG(3) }, alt: "Ưu đãi", link: { kind: "offers" } }),
				banner(8, { kind: "category", categoryId: "nhanh-cat-3" }),
			],
		},
		"a@x",
	);

	const look = (n: number, extra: Record<string, unknown>) => ({
		id: `00000000-0000-4000-8004-0000000000${String(n).padStart(2, "0")}`,
		enabled: n <= 6,
		name: `Dịp ${n}`,
		items: [{ productId: "nhanh-model-101", x: 30, y: 40 }],
		photo: PHOTO(101, 1),
		...extra,
	});
	saveLooks(
		dir,
		{
			revision: 0,
			looks: [
				look(1, {}),
				look(2, { photo: VARIANT_PHOTO, story: "Đi làm" }),
				look(3, { items: [{ productId: "nhanh-model-102", x: 10, y: 10 }, { productId: "nhanh-model-103", color: "Đen", x: 50, y: 60 }], photo: PHOTO(103, 0) }),
				look(4, { categoryIds: ["nhanh-cat-1", "nhanh-cat-2"], modelHeight: 162, modelSize: "S" }),
				look(5, { items: [{ productId: "nhanh-model-104", x: 1, y: 2 }], photo: PHOTO(104, 0), ...window }),
				look(6, { items: [{ productId: "nhanh-model-105", x: 1, y: 2 }], photo: PHOTO(105, 1) }),
				look(7, {}),
				look(8, { headline: "Mặc gì cuối tuần?" }),
				// A piece the map does not know (Nhanh 106): the look goes to unmatched.json, not half exported.
				look(9, { items: [{ productId: "nhanh-model-101", x: 1, y: 1 }, { productId: "nhanh-model-106", x: 2, y: 2 }] }),
				// A photo that is not one of the pieces' Nhanh photos.
				look(10, { photo: "https://pos.nvncdn.com/a/999-0.jpg" }),
			],
		},
		"a@x",
	);

	const feedback = createFeedback({ dataDir: dir });
	for (let i = 0; i < 20; i++)
		feedback.submit(
			{ topic: "product", mood: (i % 5) + 1, body: `Góp ý số ${i} về áo`, consent: true, contact: i % 2 ? PHONES[i] : undefined },
			{ client: `10.0.0.${i}` },
			1_700_000_000_000 + i * 1000,
		);

	const birthdays = openBirthdays(dir);
	for (const [i, phone] of PHONES.entries())
		birthdays.save({ phone, name: `Khách ${i}`, email: i % 3 ? null : `k${i}@mail.vn`, day: (i % 28) + 1, month: (i % 12) + 1, zalo: true, mail: i % 3 === 0, orderRef: `EL${i}`, now: 1_700_000_000_000 + i });
	birthdays.decline("0987654321", "EL999", 1_700_000_000_500);
	// The Zalo token pair is saved first, so a read of "any kv row" would pick it.
	birthdays.setKv("zalo:tokens", JSON.stringify({ access: ZALO_SECRET, refresh: "r" }));
	birthdays.saveSettings({ ...SRC_DEFAULTS, amount: 70000, minLeadDays: 20 });
	birthdays.close();

	// Two birthday phones had a delivered website order (fixture orders keep their own status).
	const commerce = new Database(join(dir, "commerce.sqlite"));
	commerce.exec("CREATE TABLE orders(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL)");
	for (const [ref, phone, status] of [["EL1", PHONES[1], "Delivered"], ["EL2", PHONES[2], "Delivered"], ["EL3", PHONES[3], "Canceled"]])
		commerce.prepare("INSERT INTO orders VALUES(?,?,?)").run(ref, "o", JSON.stringify({ order: { publicRef: ref, status, recipient: { mobile: phone } } }));
	commerce.close();

	setCheckoutPause(dir, "staff@elimaz.vn", true, "Kiểm kho cuối năm");
	saveCarrierSettings(dir, { revision: 0, enabled: [2, 29], preferred: 29 }, "staff@elimaz.vn");
	writeFileSync(join(dir, "crm-id-map.json"), JSON.stringify(idMap));
	return dir;
}

/** sha256 of every file under dir (names relative), to prove the export changed nothing. */
function hashes(dir: string) {
	const out: Record<string, string> = {};
	const walk = (at: string) => {
		for (const name of readdirSync(at)) {
			const file = join(at, name);
			if (statSync(file).isDirectory()) walk(file);
			else out[relative(dir, file)] = createHash("sha256").update(readFileSync(file)).digest("hex");
		}
	};
	walk(dir);
	return out;
}
const outDir = () => mkdtemp(join(tmpdir(), "elimaz-admin-export-out-"));
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

describe("export-admin-data-for-crm", () => {
	it("exports the sample with the right counts, maps Nhanh ids and changes no source file", async () => {
		const dir = await dataDir();
		const before = hashes(dir);
		const out = await outDir();
		const now = new Date("2026-11-27T01:02:03.004Z");
		const { folder, lines } = await exportAdminData({ dataDir: dir, outDir: out, now });

		expect(hashes(dir), "source files and their bytes unchanged, nothing added").toEqual(before);
		expect(folder).toBe(join(out, "admin-export-2026-11-27T01-02-03-004Z"));
		expect(statSync(folder).mode & 0o777).toBe(0o700);
		expect(readdirSync(folder).sort(), "work copy removed").toEqual(["banner-images", "data.json", "unmatched.json"]);
		for (const f of ["data.json", "unmatched.json", `banner-images/${IMG(1)}.webp`])
			expect(statSync(join(folder, f)).mode & 0o777, f).toBe(0o600);

		const data = readJson(join(folder, "data.json"));
		const unmatched = readJson(join(folder, "unmatched.json"));
		expect(data.version).toBe(1);
		expect(data.idMapGeneratedAt).toBe(idMap.generatedAt);
		expect(data.campaigns).toHaveLength(3);
		expect(data.banners.items).toHaveLength(8);
		expect(data.looks.items).toHaveLength(8);
		expect(data.feedback).toHaveLength(20);
		expect(data.birthdays.profiles).toHaveLength(30);
		expect(data.birthdays.declinedLeftOut).toBe(1);
		expect(unmatched.items.map((u: { kind: string; id: string }) => `${u.kind}:${u.id.slice(-2)}`)).toEqual([
			"look:09",
			"look:10",
		]);
		expect(lines).toEqual([
			"Campaigns: 3 exported, 0 unmatched",
			"Banners: 8 exported, 0 unmatched, 3 pictures",
			"Looks: 8 exported, 2 unmatched",
			"Feedback: 20 exported, 0 unmatched",
			"Birthdays: 30 exported (2 with a delivered web order), 0 unmatched, 1 declined left out",
			"Gift settings: saved",
			"Web-order pause: paused",
			"Web carriers: 2 enabled",
		]);

		// Campaigns: product and category targets mapped; state kept for the import (enabled → paused there).
		const byName = Object.fromEntries(data.campaigns.map((c: { name: string }) => [c.name, c]));
		expect(byName["Hai mẫu"]).toMatchObject({ scope: "products", productIds: [P(1), P(2)], percent: 20, allowCoupon: true, state: "enabled" });
		expect(byName["Sơ mi"]).toMatchObject({ scope: "categories", categories: [{ nhanhId: 2, path: ["Áo", "Áo sơ mi"] }], clearance: true, state: "draft" });
		expect(byName["Toàn shop 10%"]).not.toHaveProperty("productIds");
		expect(byName["Hai mẫu"]).not.toHaveProperty("createdBy");

		// Banners: order kept, references mapped, pictures copied (full size only).
		const banners = data.banners.items;
		expect(banners.map((b: { position: number }) => b.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
		expect(banners[0]).toMatchObject({ kind: "campaign", productIds: [P(1)] });
		expect(banners[4].category).toEqual({ nhanhId: 2, path: ["Áo", "Áo sơ mi"] });
		expect(banners[5]).toMatchObject({ image: { desktop: { file: `banner-images/${IMG(1)}.webp` } }, link: { kind: "product", productId: P(3) } });
		expect(banners[6].image.mobile).toEqual({ file: `banner-images/${IMG(3)}.webp` });
		expect(banners[7].category).toEqual({ nhanhId: 3, path: ["Váy"] });
		expect(readdirSync(join(folder, "banner-images")).sort()).toEqual([IMG(1), IMG(2), IMG(3)].map((i) => `${i}.webp`).sort());
		expect(readFileSync(join(folder, "banner-images", `${IMG(3)}.webp`), "utf8")).toBe(`webp ${IMG(3)}`);

		// Looks: the Nhanh photo URL becomes {productId, imagePosition} of the piece it belongs to.
		const looks = data.looks.items;
		expect(looks[0]).toMatchObject({ items: [{ productId: P(1), x: 30, y: 40 }], photo: { productId: P(1), imagePosition: 1 } });
		expect(looks[1].photo).toEqual({ productId: P(1), variantId: V1, imagePosition: 0 });
		expect(looks[2].photo).toEqual({ productId: P(3), imagePosition: 0 });
		expect(looks[3]).toMatchObject({ categories: [{ nhanhId: 1, path: ["Áo"] }, { nhanhId: 2, path: ["Áo", "Áo sơ mi"] }], modelHeight: 162, modelSize: "S" });
		expect(looks.filter((l: { enabled: boolean }) => l.enabled)).toHaveLength(6);
		const [missing, badPhoto] = unmatched.items;
		expect(missing.reasons).toEqual(["product nhanh-model-106: not in crm-id-map.json"]);
		expect(missing.record.items[1].productId).toBe("nhanh-model-106");
		expect(badPhoto.reasons).toEqual(["photo: not a Nhanh photo of the look's (matched) pieces"]);

		// Birthdays: delivered orders, stop token only as its hash, consent kept.
		const p = data.birthdays.profiles;
		expect(p.filter((x: { legacyDelivered: boolean }) => x.legacyDelivered).map((x: { phone: string }) => x.phone)).toEqual([PHONES[1], PHONES[2]]);
		expect(p[0]).toMatchObject({ phone: PHONES[0], day: 1, month: 1, consentZalo: true, consentMail: true, email: "k0@mail.vn", createdAt: new Date(1_700_000_000_000).toISOString() });
		expect(p[0].stopTokenSha256).toMatch(/^[0-9a-f]{64}$/);
		expect(data.giftSettings).toEqual({ saved: true, ...SRC_DEFAULTS, amount: 70000, minLeadDays: 20 });
		expect(data.checkoutPause).toMatchObject({ paused: true, reason: "Kiểm kho cuối năm", by: "staff@elimaz.vn" });
		expect(data.carriers).toMatchObject({ configured: true, enabled: [{ nhanhId: 2, code: "vtp" }, { nhanhId: 29, code: "spx" }], preferred: { nhanhId: 29, code: "spx" } });
		expect(data.feedback[0]).toMatchObject({ topic: "product", mood: 1, body: "Góp ý số 0 về áo", state: "new" });

		// What must never leave: the Zalo token pair, stop tokens, the address hash of feedback.
		const text = readFileSync(join(folder, "data.json"), "utf8") + readFileSync(join(folder, "unmatched.json"), "utf8");
		expect(text).not.toContain(ZALO_SECRET);
		expect(text).not.toContain("zalo:tokens");
		const src = new Database(join(dir, "birthday.sqlite"), { readonly: true });
		const tokens = src.prepare("SELECT stop_token FROM birthdays").all() as { stop_token: string }[];
		src.close();
		for (const t of tokens) expect(text).not.toContain(t.stop_token);
		const fb = new Database(join(dir, "feedback.sqlite"), { readonly: true });
		const clientHash = (fb.prepare("SELECT client_hash FROM feedback LIMIT 1").get() as { client_hash: string }).client_hash;
		fb.close();
		expect(text).not.toContain(clientHash);
		expect(text).not.toContain("clientHash");
		// The printed lines carry counts only.
		expect(lines.join("\n")).not.toMatch(/09\d{8}|Khách|Góp ý/);
	});

	it("an export of the same data twice gives the same data.json apart from the time", async () => {
		const dir = await dataDir();
		const out = await outDir();
		const a = await exportAdminData({ dataDir: dir, outDir: out, now: new Date("2026-11-27T01:00:00Z") });
		const b = await exportAdminData({ dataDir: dir, outDir: out, now: new Date("2026-11-27T02:00:00Z") });
		const strip = (f: string) => ({ ...readJson(join(f, "data.json")), exportedAt: "" });
		expect(strip(b.folder)).toEqual(strip(a.folder));
		await expect(exportAdminData({ dataDir: dir, outDir: out, now: new Date("2026-11-27T02:00:00Z") }), "same folder twice").rejects.toThrow();
	});

	it("refuses an output folder inside the repository or the data folder, and a missing map", async () => {
		const dir = await dataDir();
		await expect(exportAdminData({ dataDir: dir, outDir: fileURLToPath(new URL("../.tmp-export", import.meta.url)) })).rejects.toThrow(/outside the repository/);
		await expect(exportAdminData({ dataDir: dir, outDir: join(dir, "exports") })).rejects.toThrow(/outside the repository/);
		// The same folder written in the other Unicode form (macOS opens both): still refused. Only on macOS: Linux
		// treats the two forms as two different folders, so the other form simply does not exist there (CI runs Linux).
		if (process.platform === "darwin") {
			const vn = await mkdtemp(join(tmpdir(), "Thời trang-"));
			writeFileSync(join(vn, "crm-id-map.json"), JSON.stringify(idMap));
			seedNhanh(vn);
			for (const form of ["NFC", "NFD"] as const)
				await expect(exportAdminData({ dataDir: vn.normalize(form === "NFC" ? "NFD" : "NFC"), outDir: join(vn.normalize(form), "exports") }), form).rejects.toThrow(/outside the repository/);
		}
		await expect(exportAdminData({ dataDir: dir, outDir: await outDir(), mapFile: join(dir, "nope.json") })).rejects.toThrow(/no crm-id-map.json/);
		writeFileSync(join(dir, "bad-map.json"), JSON.stringify({ ...idMap, products: { "101": "not-a-uuid" } }));
		await expect(exportAdminData({ dataDir: dir, outDir: await outDir(), mapFile: join(dir, "bad-map.json") })).rejects.toThrow(/not a crm-id-map/);
	});

	it("a data folder that does not exist, or a worktree of the repo as output, is refused", async () => {
		const dir = await dataDir();
		await expect(exportAdminData({ dataDir: join(dir, "typo"), outDir: await outDir(), mapFile: join(dir, "crm-id-map.json"), nhanhDir: dir })).rejects.toThrow(/no data folder/);
		const here = fileURLToPath(new URL("..", import.meta.url));
		let others: string[] = [];
		try {
			others = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: here, encoding: "utf8" })
				.split("\n")
				.filter((l) => l.startsWith("worktree "))
				.map((l) => l.slice(9));
		} catch {
			/* no git here: nothing more to check */
		}
		for (const wt of others.slice(0, 2))
			await expect(exportAdminData({ dataDir: dir, outDir: join(wt, ".tmp-admin-export") }), wt).rejects.toThrow(/outside the repository/);
	});

	it("a write between copying a database and its -wal stops the export; an out-dir in the Nhanh folder is refused", async () => {
		const dir = await dataDir();
		writeFileSync(join(dir, "admin.sqlite-wal"), "");
		const to = await outDir();
		expect(() =>
			copySqlite(dir, to, ["admin.sqlite"], () => writeFileSync(join(dir, "admin.sqlite-wal"), "x")),
		).toThrow(/admin.sqlite changed while it was copied/);
		const nh = await mkdtemp(join(tmpdir(), "elimaz-admin-export-nhanh-"));
		seedNhanh(nh);
		await expect(exportAdminData({ dataDir: dir, nhanhDir: nh, outDir: join(nh, "exports") })).rejects.toThrow(/outside the repository/);
	});

	it("a failed read leaves no export folder behind", async () => {
		const dir = await dataDir();
		const db = new Database(join(dir, "commerce.sqlite"));
		db.prepare("INSERT INTO discount_campaigns VALUES(?,?)").run("broken", "{not json");
		db.pragma("wal_checkpoint(TRUNCATE)");
		db.close();
		const out = await outDir();
		await expect(exportAdminData({ dataDir: dir, outDir: out })).rejects.toThrow();
		expect(readdirSync(out)).toEqual([]);
	});

	it("an empty data folder (nothing saved in the admin) exports defaults", async () => {
		const dir = await mkdtemp(join(tmpdir(), "elimaz-admin-export-empty-"));
		seedNhanh(dir);
		writeFileSync(join(dir, "crm-id-map.json"), JSON.stringify(idMap));
		const before = hashes(dir);
		const { folder, lines } = await exportAdminData({ dataDir: dir, outDir: await outDir() });
		expect(hashes(dir)).toEqual(before);
		const data = readJson(join(folder, "data.json"));
		expect(data).toMatchObject({ campaigns: [], banners: null, looks: null, feedback: [], birthdays: { profiles: [], declinedLeftOut: 0 } });
		expect(data.giftSettings).toEqual({ saved: false, ...SRC_DEFAULTS });
		expect(data.checkoutPause).toEqual({ paused: false });
		expect(data.carriers).toEqual({ configured: false });
		expect(lines).toContain("Web carriers: never set (every carrier)");
		expect(lines).toContain("Looks: never saved");
	});

	it("the copy of the gift defaults equals the website's", () => {
		expect(DEFAULT_GIFT_SETTINGS).toEqual(SRC_DEFAULTS);
	});

	it("parseArgs needs --out-dir and refuses unknown or valueless flags", () => {
		expect(parseArgs(["--out-dir", "/x"])).toEqual({ "--out-dir": "/x" });
		expect(parseArgs([])).toBeNull();
		expect(parseArgs(["--data-dir", "/d"])).toBeNull();
		expect(parseArgs(["--out-dir", "/x", "--apply"])).toBeNull();
		expect(parseArgs(["--out-dir", "--map", "/m"])).toBeNull();
	});
});

describe("buildExport (one bad reference keeps the whole record out)", () => {
	const base = async () =>
		readSources(await dataDir(), await mkdtemp(join(tmpdir(), "elimaz-admin-export-no-nhanh-")));
	const sources = async (): Promise<Sources> => {
		const dir = await dataDir();
		return readSources(dir, dir);
	};

	it("a campaign with an unknown target goes to unmatched, and so does a banner that points to it", async () => {
		const src = await sources();
		const some = src.campaigns.find((c) => c.name === "Hai mẫu");
		if (!some) throw new Error("fixture");
		some.targetIds = ["nhanh-model-101", "nhanh-model-106"];
		const r = buildExport(src, idMap, new Set());
		expect(r.data.campaigns.map((c) => c.name)).not.toContain("Hai mẫu");
		expect(r.unmatched.items.filter((u) => u.kind !== "look")).toEqual([
			expect.objectContaining({ kind: "campaign", reasons: ["product nhanh-model-106: not in crm-id-map.json"] }),
			expect.objectContaining({ kind: "banner", reasons: [`campaign ${some.id} is in unmatched.json`] }),
		]);
		expect(r.data.banners?.items).toHaveLength(7);
	});

	it("a missing banner picture, an unknown category, a foreign carrier and bad settings are all reported", async () => {
		const src = await sources();
		src.bannerImages.delete(IMG(3));
		src.banners?.items.push({ id: "00000000-0000-4000-8003-000000000009", enabled: false, kind: "category", categoryId: "nhanh-cat-77" });
		src.carriers = JSON.stringify({ revision: 1, enabled: [2, 5], preferred: 2 });
		src.giftSettings = JSON.stringify({ ...SRC_DEFAULTS, amount: 5000 });
		const r = buildExport(src, idMap, new Set());
		const reasons = Object.fromEntries(r.unmatched.items.filter((u) => u.kind !== "look").map((u) => [`${u.kind}:${u.id.slice(-1)}`, u.reasons]));
		expect(reasons).toEqual({
			"banner:7": [`picture "${IMG(3)}" not in banner-images/`],
			"banner:9": ['category "nhanh-cat-77": not a Nhanh category in nhanh.sqlite'],
			"carriers:s": ["carrier 5 unknown"],
			"giftSettings:s": ["saved settings are not valid (the website uses its defaults)"],
		});
		expect(r.data.carriers).toEqual({ leftOut: true });
		expect(r.images).not.toContain(IMG(3));
	});

	it("a left-out birthday or campaign carries no stop token and no staff email into unmatched.json", async () => {
		const src = await sources();
		src.birthdays.push({ ...src.birthdays[0], phone: "0900000999", day: null, stop_token: "RAW-STOP-TOKEN" });
		const some = src.campaigns.find((c) => c.name === "Hai mẫu");
		if (!some) throw new Error("fixture");
		some.targetIds = ["nhanh-model-106"];
		const r = buildExport(src, idMap, new Set());
		const text = JSON.stringify(r.unmatched);
		const left = r.unmatched.items.find((u) => u.kind === "birthday");
		expect(left?.reasons).toEqual(["no day or month"]);
		expect(left?.record).toMatchObject({ stopTokenSha256: createHash("sha256").update("RAW-STOP-TOKEN").digest("hex") });
		expect(text).not.toContain("RAW-STOP-TOKEN");
		expect(text).not.toContain("a@x");
		expect(text).not.toContain("createdBy");
	});

	it("carriers never set but one preferred, and categories whose parent Nhanh no longer lists", async () => {
		const src = await sources();
		src.carriers = JSON.stringify({ revision: 3, enabled: null, preferred: 26 });
		src.nhanh.categories.set(8, { name: "Đầm", parentId: 404 }); // parent deleted in Nhanh → top level
		src.nhanh.categories.set(9, { name: "Khác", parentId: 9 }); // its own parent → top level
		src.nhanh.categories.set(10, { name: "A", parentId: 11 });
		src.nhanh.categories.set(11, { name: "B", parentId: 10 }); // a loop → unmatched
		src.banners?.items.push(
			{ id: "00000000-0000-4000-8003-000000000011", enabled: false, kind: "category", categoryId: "nhanh-cat-8" },
			{ id: "00000000-0000-4000-8003-000000000012", enabled: false, kind: "category", categoryId: "nhanh-cat-9" },
			{ id: "00000000-0000-4000-8003-000000000013", enabled: false, kind: "category", categoryId: "nhanh-cat-10" },
		);
		const r = buildExport(src, idMap, new Set());
		expect(r.data.carriers).toEqual({ configured: false, revision: 3, preferred: { nhanhId: 26, code: "best" } });
		const cats = r.data.banners?.items.slice(-2).map((b) => b.category);
		expect(cats).toEqual([{ nhanhId: 8, path: ["Đầm"] }, { nhanhId: 9, path: ["Khác"] }]);
		expect(r.unmatched.items.filter((u) => u.kind === "banner").map((u) => u.reasons)).toEqual([
			["category nhanh-cat-10: parent loop in nhanh.sqlite"],
		]);
	});

	it("needs nhanh.sqlite (photos and categories come from it)", async () => {
		await expect(base()).rejects.toThrow(/no nhanh.sqlite/);
	});
});
