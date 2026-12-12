// Restore a backup made by scripts/backup.mjs into an EMPTY data directory (stop the app first).
// Usage: node scripts/restore.mjs <backupDir> <dataDir>
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import Database from "better-sqlite3";

const [backupArg, dataArg] = process.argv.slice(2);
if (!backupArg || !dataArg) {
	console.error("Usage: node scripts/restore.mjs <backupDir> <dataDir>");
	process.exit(1);
}
const backup = resolve(backupArg), dataDir = resolve(dataArg);
const manifest = JSON.parse(readFileSync(join(backup, "manifest.json"), "utf8"));
if (existsSync(dataDir) && readdirSync(dataDir).length) {
	console.error("Data directory is not empty; refusing to overwrite. Move it aside first.");
	process.exit(2);
}
for (const f of manifest.files) {
	const hash = createHash("sha256").update(readFileSync(join(backup, f.path))).digest("hex");
	if (hash !== f.sha256) {
		console.error(`Checksum mismatch: ${f.path}`);
		process.exit(3);
	}
}
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
for (const f of manifest.files) {
	const to = join(dataDir, f.path);
	mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
	copyFileSync(join(backup, f.path), to);
	chmodSync(to, 0o600);
	if (f.path.endsWith(".sqlite")) {
		const db = new Database(to, { fileMustExist: true });
		try {
			if (db.pragma("integrity_check", { simple: true }) !== "ok") throw new Error(`Integrity check failed: ${f.path}`);
		} finally {
			db.close();
		}
	}
}
console.log(JSON.stringify({ restored: dataDir, files: manifest.files.length }));
