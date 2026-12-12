import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Owner 09/11/2026: catalog({ size: 100 }) returns one page, the newest 100 models. With 199 models on sale the admin
// looks search could not find EQ27.008 (158th), saved looks were flagged "không còn trên website" and the home page
// hid "Hôm nay mặc gì?". The same mistake had been fixed once for the category counts but not swept. Any read of the
// whole catalogue must use catalogAll (it follows the cursor); a first page that is meant (the newest few, the best
// sellers) says so in a "first page on purpose" comment right above it.
const SRC = join(__dirname, "..", "src");
const files = (dir: string): string[] =>
	readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory()
			? files(path)
			: /\.(ts|tsx)$/.test(name)
				? [path]
				: [];
	});

describe("whole catalogue reads", () => {
	it("use catalogAll, or say why one page is enough", () => {
		const offenders: string[] = [];
		for (const file of files(SRC)) {
			const rel = relative(SRC, file);
			if (rel === join("server", "commerce", "read.ts")) continue;
			const lines = readFileSync(file, "utf8").split("\n");
			lines.forEach((line, i) => {
				// One page of the catalogue: .catalog({ … size: 100 … }) on this line or the next.
				const call = `${line}\n${lines[i + 1] ?? ""}`;
				if (!/\.catalog\(\{[^}]*size:\s*100\b/.test(call)) return;
				if (!/\.catalog\(/.test(line)) return;
				const above = lines.slice(Math.max(0, i - 3), i).join("\n");
				if (!/first page on purpose/.test(above))
					offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
			});
		}
		expect(offenders).toEqual([]);
	});
});
