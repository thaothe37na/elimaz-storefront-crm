// Consistent backup of the website data directory (spec 10/17: SQLite on one persistent disk).
// Usage: node scripts/backup.mjs <dataDir> <backupRoot> [keep=14]
// Each SQLite file is copied with the online backup API (safe while the app runs, WAL included);
// private files (support images, secrets, Nhanh token) are copied as-is. A manifest records sha256 per file.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import Database from "better-sqlite3";

const [dataDirArg, rootArg, keepArg] = process.argv.slice(2);
if (!dataDirArg || !rootArg) {
	console.error("Usage: node scripts/backup.mjs <dataDir> <backupRoot> [keep]");
	process.exit(1);
}
const dataDir = resolve(dataDirArg), root = resolve(rootArg), keep = Math.max(1, Number(keepArg ?? 14));
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = join(root, stamp);
mkdirSync(target, { recursive: true, mode: 0o700 });
const files = [];
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
function walk(dir) {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		const rel = relative(dataDir, full);
		if (statSync(full).isDirectory()) {
			if (name === "backups") continue;
			mkdirSync(join(target, rel), { recursive: true, mode: 0o700 });
			walk(full);
		} else if (/\.sqlite-(wal|shm)$/.test(name)) continue;
		else files.push(rel);
	}
}
walk(dataDir);
for (const rel of files) {
	const from = join(dataDir, rel), to = join(target, rel);
	if (rel.endsWith(".sqlite")) {
		const db = new Database(from, { readonly: true, fileMustExist: true });
		try {
			await db.backup(to);
		} finally {
			db.close();
		}
	} else copyFileSync(from, to);
	chmodSync(to, 0o600);
}
const manifest = { createdAt: new Date().toISOString(), files: files.map((f) => ({ path: f, sha256: sha(join(target, f)) })) };
writeFileSync(join(target, "manifest.json"), JSON.stringify(manifest, null, 1), { mode: 0o600 });
// Retention: keep the newest N backups.
const all = readdirSync(root).filter((d) => existsSync(join(root, d, "manifest.json"))).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(root, old), { recursive: true, force: true });
console.log(JSON.stringify({ backup: target, files: files.length }));
