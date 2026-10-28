import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { productStyles } from "../../features/catalog/styles";
import { type ProductSpec, specKey } from "../../features/catalog/specs";

/**
 * How the website shows the specifications staff enter as Nhanh attributes (admin "Thuộc tính sản phẩm").
 * Nhanh stays the source of the values; these settings only rename, hide, order and choose the filters.
 * An attribute nobody has configured yet shows on the product page and is offered as a filter.
 * Stored in commerce.sqlite with a revision (concurrent saves get REVISION_CONFLICT) and an audit row per save.
 */
export const specSettingSchema = z.strictObject({
	key: z.string().regex(/^[a-z0-9-]{1,60}$/),
	/** Name shown instead of Nhanh's; blank = Nhanh's name. */
	label: z.string().trim().max(60).default(""),
	/** Shown in "Thông tin sản phẩm" on the product page. */
	show: z.boolean().default(true),
	/** Offered in the catalogue filter (when at least two values exist). */
	filter: z.boolean().default(true),
});
export const specSettingsSchema = z.strictObject({
	revision: z.number().int().safe().nonnegative(),
	/**
	 * "Kiểu dáng" read from the product name (Dài tay, Cổ đức…) for products that have no specification in Nhanh
	 * yet. Turn off once staff have entered attributes.
	 */
	nameStyles: z.boolean().default(true),
	/** Order of this list = display order; attributes not listed follow in Nhanh's order. */
	specs: z
		.array(specSettingSchema)
		.max(60)
		.refine((l) => new Set(l.map((s) => s.key)).size === l.length),
});
export type SpecSettings = z.infer<typeof specSettingsSchema>;
export const defaultSpecSettings: SpecSettings = {
	revision: 0,
	nameStyles: true,
	specs: [],
};
export const NAME_STYLE_KEY = specKey("Kiểu dáng");

/** One product's specifications as the website shows them. */
export function displaySpecs(
	product: { name: string; specs?: ProductSpec[] },
	settings: SpecSettings,
): ProductSpec[] {
	const fromName = productStyles(product.name);
	const specs: ProductSpec[] = product.specs?.length
		? product.specs
		: settings.nameStyles && fromName.length
			? [{ key: NAME_STYLE_KEY, name: "Kiểu dáng", values: fromName }]
			: [];
	const position = new Map(settings.specs.map((s, i) => [s.key, i]));
	const at = (key: string) => position.get(key) ?? settings.specs.length;
	return specs
		.map((s, i) => ({ s, i }))
		.sort((a, b) => at(a.s.key) - at(b.s.key) || a.i - b.i)
		.map(({ s }) => {
			const rule = settings.specs[position.get(s.key) ?? -1];
			if (!rule) return s;
			return {
				...s,
				...(rule.label ? { name: rule.label } : {}),
				...(rule.show ? {} : { hidden: true as const }),
				...(rule.filter ? {} : { noFilter: true as const }),
			};
		});
}

const ddl = `CREATE TABLE IF NOT EXISTS spec_settings(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS spec_settings_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,actor TEXT NOT NULL,payload TEXT NOT NULL);`;
export class SpecSettingsError extends Error {
	constructor(
		public code: string,
		public status: number,
	) {
		super(code);
	}
}
export function specSettings(dataDir: string): SpecSettings {
	const file = join(dataDir, "commerce.sqlite");
	if (!existsSync(file)) return defaultSpecSettings;
	const db = new Database(file, { readonly: true, fileMustExist: true });
	try {
		if (
			!db
				.prepare("SELECT 1 FROM sqlite_master WHERE name='spec_settings'")
				.get()
		)
			return defaultSpecSettings;
		const row = db
			.prepare("SELECT revision,payload FROM spec_settings WHERE id=1")
			.get() as { revision: number; payload: string } | undefined;
		if (!row) return defaultSpecSettings;
		const r = specSettingsSchema.safeParse({
			...JSON.parse(row.payload),
			revision: row.revision,
		});
		return r.success ? r.data : defaultSpecSettings;
	} finally {
		db.close();
	}
}
export function saveSpecSettings(dataDir: string, raw: unknown, actor: string) {
	const parsed = specSettingsSchema.safeParse(raw);
	if (!parsed.success) throw new SpecSettingsError("INVALID_INPUT", 400);
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const file = join(dataDir, "commerce.sqlite");
	const isNew = !existsSync(file);
	const db = new Database(file);
	chmodSync(file, 0o600);
	if (isNew) db.pragma("journal_mode = WAL");
	db.pragma("synchronous = FULL");
	db.pragma("busy_timeout = 5000");
	try {
		db.exec(ddl);
		return db
			.transaction(() => {
				const current =
					(
						db.prepare("SELECT revision FROM spec_settings WHERE id=1").get() as
							| { revision: number }
							| undefined
					)?.revision ?? 0;
				if (current !== parsed.data.revision)
					throw new SpecSettingsError("REVISION_CONFLICT", 409);
				const next = current + 1;
				const { revision: _, ...rest } = parsed.data;
				const payload = JSON.stringify(rest);
				db.prepare(
					"INSERT INTO spec_settings VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",
				).run(next, payload);
				db.prepare(
					"INSERT INTO spec_settings_audit(at,actor,payload) VALUES(?,?,?)",
				).run(new Date().toISOString(), actor, payload);
				return { ...parsed.data, revision: next };
			})
			.immediate();
	} finally {
		db.close();
	}
}
