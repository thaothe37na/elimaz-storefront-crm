import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { specKey } from "../src/features/catalog/specs";
import {
	ADMIN_COOKIE,
	hashPassword,
	issueSession,
} from "../src/server/admin/auth";
import { createAdminHandler } from "../src/server/admin/http";

afterEach(() => vi.unstubAllEnvs());
it("lists the attributes staff entered in Nhanh, saves display settings, and names products still missing them", async () => {
	const dataDir = mkdtempSync(join(tmpdir(), "admin-specs-"));
	const origin = "http://localhost";
	const spec = (name: string, ...values: string[]) => ({
		key: specKey(name),
		name,
		values,
	});
	const product = (id: string, specs?: ReturnType<typeof spec>[]) => ({
		id,
		slug: id,
		name: `Sơ mi ${id}`,
		code: id.toUpperCase(),
		categoryId: "cat-1",
		mediaStatus: "AVAILABLE" as const,
		galleryByColor: {},
		variants: [],
		...(specs ? { specs } : {}),
	});
	const handle = createAdminHandler({
		dataDir,
		origin,
		mode: "fixture",
		products: () => [],
		categories: () => [{ id: "cat-1", name: "Sơ mi nữ" }],
		specProducts: () => [
			product("a", [spec("Chất liệu", "Linen"), spec("Kiểu cổ", "Cổ đức")]),
			product("b", [spec("Chất liệu", "Linen", "Tơ Hàn")]),
			product("c"),
		],
	});
	vi.stubEnv("ADMIN_ACCOUNTS", `staff:${hashPassword("password-long-123")}`);
	const cookie = `${ADMIN_COOKIE}=${issueSession(dataDir, "staff")}`;
	const call = (path: string, input?: unknown, auth = true) =>
		handle(
			new Request(`${origin}/api/admin/${path}`, {
				method: input ? "POST" : "GET",
				headers: {
					origin,
					cookie: auth ? cookie : "",
					"content-type": "application/json",
				},
				body: input ? JSON.stringify(input) : undefined,
			}),
			path.split("/"),
		);
	expect((await call("specs", undefined, false)).status).toBe(401);
	const overview = (await (await call("specs")).json()).data;
	expect(overview).toMatchObject({
		revision: 0,
		nameStyles: true,
		settings: [],
		onSale: 3,
		missing: {
			total: 1,
			items: [{ id: "c", code: "C", category: "Sơ mi nữ" }],
		},
	});
	expect(overview.attributes).toEqual([
		{
			key: "chat-lieu",
			name: "Chất liệu",
			products: 2,
			values: [
				{ value: "Linen", count: 2 },
				{ value: "Tơ Hàn", count: 1 },
			],
		},
		{
			key: "kieu-co",
			name: "Kiểu cổ",
			products: 1,
			values: [{ value: "Cổ đức", count: 1 }],
		},
	]);
	const settings = {
		revision: 0,
		nameStyles: false,
		specs: [{ key: "kieu-co", label: "Cổ áo", show: true, filter: false }],
	};
	const saved = await call("specs/save", settings);
	expect(saved.status).toBe(200);
	expect((await saved.json()).data.revision).toBe(1);
	expect((await call("specs/save", settings)).status).toBe(409);
	expect(
		(await call("specs/save", { revision: 1, specs: [{ key: "Có dấu" }] }))
			.status,
	).toBe(400);
	const audits = (await (await call("audit")).json()).data;
	expect(audits[0]).toMatchObject({ actor: "staff", action: "specs.save" });
});
