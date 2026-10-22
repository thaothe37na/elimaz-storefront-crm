import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { hashPassword } from "../src/server/admin/auth";
import { createAdminHandler } from "../src/server/admin/http";
import { createHandler } from "../src/server/commerce/http";

const origin = "http://127.0.0.1:4175";
afterEach(() => vi.unstubAllEnvs());

it("staff move a case through allowed states, ask for information and the customer answers once", async () => {
	vi.stubEnv(
		"ADMIN_ACCOUNTS",
		`staff@elimaz.vn:${hashPassword("mat-khau-du-dai-1")}`,
	);
	const dataDir = await mkdtemp(join(tmpdir(), "elimaz-staff-"));
	const shop = createHandler({
		mode: "fixture",
		deployment: "staging",
		origin,
		dataDir,
	});
	const admin = createAdminHandler({
		dataDir,
		origin,
		mode: "fixture",
		products: () => [],
	});
	const cookie = (
		await shop(new Request(origin + "/commerce/v1/categories"), ["categories"])
	).headers
		.get("set-cookie")!
		.split(";")[0];
	const call = (path: string, body?: unknown, who = cookie) =>
		shop(
			new Request(origin + "/commerce/v1/" + path, {
				method: body === undefined ? "GET" : "POST",
				headers: {
					Origin: origin,
					Cookie: who,
					...(body !== undefined ? { "Content-Type": "application/json" } : {}),
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}),
			path.split("/"),
		);
	const data = {
		lines: [{ variantId: "test-skirt-navy-xl", quantity: 1 }],
		recipient: {
			name: "Khách thử",
			mobile: "0900000000",
			address: "Địa chỉ thử nghiệm",
			cityId: 101,
			wardId: 10101,
			locationVersion: "v2",
		},
	};
	const options = await (await call("shipping-options", data)).json();
	const quote = await (
		await call("quotes", {
			...data,
			shippingOptionRef: options.data.options[0].ref,
		})
	).json();
	const ref = (
		await (
			await call("checkouts", {
				quoteId: quote.data.id,
				quoteVersion: 1,
				idempotencyKey: "staff-flow-order-1",
			})
		).json()
	).data.orderRef;
	const caseRef = (
		await (
			await call(`orders/${ref}/service-requests`, {
				idempotencyKey: "staff-flow-case-1",
				type: "QUESTION",
				reason: "OTHER",
				message: "Cho tôi hỏi thời gian giao",
			})
		).json()
	).data.ref;

	const staffCookie = (
		await admin(
			new Request(origin + "/api/admin/login", {
				method: "POST",
				headers: { Origin: origin, "Content-Type": "application/json" },
				body: JSON.stringify({
					email: "staff@elimaz.vn",
					password: "mat-khau-du-dai-1",
				}),
			}),
			["login"],
		)
	).headers
		.get("set-cookie")!
		.split(";")[0];
	const act = (body: unknown) =>
		admin(
			new Request(origin + "/api/admin/support-case", {
				method: "POST",
				headers: {
					Origin: origin,
					Cookie: staffCookie,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(body),
			}),
			["support-case"],
		);
	expect((await act({ ref: caseRef, state: "NEEDS_INFO" })).status).toBe(400); // must say what is needed
	expect((await act({ ref: caseRef, state: "ITEMS_RECEIVED" })).status).toBe(
		409,
	); // not an allowed step
	expect((await act({ ref: caseRef, state: "CONFIRMED" })).status).toBe(400); // exchange only, with ship-back
	expect(
		(
			await act({
				ref: caseRef,
				state: "NEEDS_INFO",
				message: "Bạn cần giao trước ngày nào?",
			})
		).status,
	).toBe(200);

	expect(
		(
			await call(
				`service-requests/${caseRef}/reply`,
				{ message: "Trước thứ Sáu" },
				"elimaz_fixture_session=" + "0".repeat(64),
			)
		).status,
	).toBe(404);
	const replied = await call(`service-requests/${caseRef}/reply`, {
		message: "Trước thứ Sáu tuần này",
	});
	expect(replied.status).toBe(200);
	const after = (await replied.json()).data;
	expect(after.state).toBe("IN_REVIEW");
	expect(after.replies.map((r: { from: string }) => r.from)).toEqual([
		"staff",
		"customer",
	]);
	expect(
		(
			await call(`service-requests/${caseRef}/reply`, {
				message: "Thêm lần nữa",
			})
		).status,
	).toBe(409);

	expect((await act({ ref: caseRef, state: "REJECTED" })).status).toBe(400); // reason required
	expect(
		(
			await act({
				ref: caseRef,
				state: "RESOLVED",
				message: "ELIMAZ sẽ giao trước thứ Sáu.",
			})
		).status,
	).toBe(200);
	expect(
		(await act({ ref: caseRef, message: "Thêm thông tin sau khi đóng" }))
			.status,
	).toBe(409); // closed
	const list = await (
		await admin(
			new Request(origin + "/api/admin/audit", {
				headers: { Cookie: staffCookie },
			}),
			["audit"],
		)
	).json();
	expect(
		list.data.filter((a: { action: string }) => a.action === "support.update"),
	).toHaveLength(2);
});
