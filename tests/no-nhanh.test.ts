// Task 222 (M5-39): the Nhanh adapter is gone from the website. Nothing under src/ (nor the build and deploy files)
// may name Nhanh any more: no module, route, env variable, mode or comment. Three kinds of text are allowed, each for
// a reason written below; anything else that matches fails with its file and line.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
/**
 * Whole files that must name the old system:
 * - legacy-redirect: old product and category URLs (from crm-id-map.json) answer 301 to the CRM page (Task 215).
 * - legacy-source: orders placed before the switch keep their stored source name; read only, never written.
 */
const ALLOWED_FILES = new Set([
	"src/server/crm/legacy-redirect.ts",
	"src/server/crm/legacy-redirect.test.ts",
	"src/features/checkout/legacy-source.ts",
]);
/** Extra files outside src/ that set up the build and the server: no Nhanh env or setting may be left there. */
const EXTRA_FILES = ["Dockerfile", "compose.production.yml", "next.config.ts"];
/** The carrier "Giao Hàng Nhanh" and the fixture service named "Nhanh" (fast) are Vietnamese names, not the system. */
const ALLOWED_PHRASES = [/Giao Hàng Nhanh/g, /\bservice(Name)?: "Nhanh"/g];
/** Vietnamese "nhanh" (fast): lower case after a Vietnamese word ("Thêm nhanh", "quá nhanh", "mua nhanh"). */
const VIETNAMESE_WORD = /(\S+) nhanh(?![\p{L}\p{N}_\-/]|\.\p{L})/gu;
const vietnamese = (before: string) =>
	/[^\x00-\x7f]/.test(before) || /^(mua|giao)$/i.test(before);

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? files(path) : [path];
	});
}
/** Every line of `text` that still names Nhanh outside the allowed phrases. */
function nhanhLines(text: string): { line: number; text: string }[] {
	return text.split("\n").flatMap((raw, i) => {
		let line = raw;
		for (const p of ALLOWED_PHRASES) line = line.replace(p, "");
		line = line.replace(VIETNAMESE_WORD, (all, before: string) =>
			vietnamese(before.replace(/^[^\p{L}]+/u, "")) ? before : all,
		);
		return /nhanh/i.test(line) ? [{ line: i + 1, text: raw.trim() }] : [];
	});
}

describe("no Nhanh left on the website (Task 222)", () => {
	it("the rule itself: system names fail, Vietnamese words and the carrier name pass", () => {
		for (const bad of [
			'import { x } from "../nhanh/client";',
			"// Product photos from Nhanh's CDN",
			'mode: "nhanh"',
			"process.env.NHANH_FREE_SHIP_THRESHOLD",
			"nhanhProductId: 1",
			"in nhanh mode",
			'id.startsWith("nhanh-model-")',
			"createNhanhSource()",
			'join(dir, "nhanh.sqlite")',
		])
			expect(nhanhLines(bad), bad).toHaveLength(1);
		for (const ok of [
			"aria-label={`Thêm nhanh ${name}`}",
			'{result("Thao tác quá nhanh", "Vui lòng đợi")}',
			"Giao nhanh, đóng gói cẩn thận.",
			"giao hàng nhanh chóng và an toàn.",
			'carrierName: "Giao Hàng Nhanh",',
			'{ name: "Hãng giao hàng B", service: "Nhanh", fee: 45000 }',
			"mua có nhanh và dễ không.",
			'"Gọn và nhanh",',
			"quyết định nhanh. Mẫu sơ mi mới",
		])
			expect(nhanhLines(ok), ok).toEqual([]);
	});

	it("src/ and the build files name no Nhanh module, route, env, mode or comment", () => {
		const found: string[] = [];
		const all = [
			...files(join(root, "src")),
			...EXTRA_FILES.map((f) => join(root, f)),
		];
		for (const path of all) {
			const rel = relative(root, path).split("\\").join("/");
			if (ALLOWED_FILES.has(rel)) continue;
			if (/nhanh/i.test(rel)) found.push(`${rel} (file name)`);
			if (!/\.(tsx?|mjs|js|css|json|ya?ml)$|Dockerfile$/.test(rel)) continue;
			for (const hit of nhanhLines(readFileSync(path, "utf8")))
				found.push(`${rel}:${hit.line} ${hit.text.slice(0, 120)}`);
		}
		expect(found).toEqual([]);
	});
});
