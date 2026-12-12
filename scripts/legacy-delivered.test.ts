// Task 222: the opening-night export scripts still count orders the old POS reported delivered (nhanh.sqlite); this is
// the test src/server/birthday/delivered.ts had on crm/m5 (tests/birthday.test.ts), now for scripts/legacy-delivered.ts.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { deliveredPhones } from "./legacy-delivered";

const tmp = () => mkdtemp(join(tmpdir(), "elimaz-legacy-delivered-"));

it("counts a website order Nhanh reports delivered, never a cancelled or deleted one", async () => {
	const dir = await tmp();
	const commerce = new Database(join(dir, "commerce.sqlite"));
	commerce.exec(
		"CREATE TABLE orders(id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL)",
	);
	const order = (ref: string, mobile: string, status: string) =>
		commerce
			.prepare("INSERT INTO orders VALUES(?,?,?)")
			.run(
				ref,
				"o",
				JSON.stringify({
					order: { publicRef: ref, status, recipient: { mobile } },
				}),
			);
	order("ELIMAZ-a", "0900000001", "AwaitingConfirmation"); // Nhanh: delivered
	order("ELIMAZ-b", "0900000002", "Delivered"); // fixture order, no Nhanh projection
	order("ELIMAZ-c", "0900000003", "AwaitingConfirmation"); // Nhanh: cancelled
	order("ELIMAZ-d", "0900000004", "AwaitingConfirmation"); // Nhanh: delivered, then deleted
	order("ELIMAZ-e1", "0900000005", "AwaitingConfirmation"); // cancelled, then a second order delivered
	order("ELIMAZ-e2", "0900000005", "AwaitingConfirmation");
	commerce.close();
	const nhanh = new Database(join(dir, "nhanh.sqlite"));
	nhanh.exec(
		"CREATE TABLE nhanh_state(key TEXT PRIMARY KEY, value TEXT NOT NULL)",
	);
	const projection = (ref: string, p: object) =>
		nhanh
			.prepare("INSERT INTO nhanh_state VALUES(?,?)")
			.run(`order:${ref}`, JSON.stringify(p));
	projection("ELIMAZ-a", { status: "Delivered" });
	projection("ELIMAZ-c", { status: "Cancelled" });
	projection("ELIMAZ-d", { status: "Delivered", deletedAt: 1 });
	projection("ELIMAZ-e1", { status: "Cancelled" });
	projection("ELIMAZ-e2", { status: "Delivered" });
	nhanh.close();
	const phones = [
		"0900000001",
		"0900000002",
		"0900000003",
		"0900000004",
		"0900000005",
		"0900000006",
	];
	expect([...deliveredPhones(phones, dir, dir)].sort()).toEqual([
		"0900000001",
		"0900000002",
		"0900000005",
	]);
	expect(deliveredPhones(phones, await tmp()).size, "no orders yet").toBe(0);
});
