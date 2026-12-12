import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createCustomerAuth } from "../src/server/auth/config";

const origin = "http://127.0.0.1:4176",
	password = "OnlyForTest!4729";
async function setup() {
	const directory = await mkdtemp(join(tmpdir(), "elimaz-account-"));
	return createCustomerAuth({
		origin,
		dataDir: directory,
		stage: "staging",
		secret: "only-for-tests-long-secret-at-least-32-characters-2026",
	});
}
async function call(
	app: Awaited<ReturnType<typeof setup>>,
	path: string,
	body?: unknown,
	cookie?: string,
) {
	return app.handle(
		new Request(origin + "/api/auth/" + path, {
			method: body ? "POST" : "GET",
			headers: {
				...(body ? { "content-type": "application/json", origin } : {}),
				...(cookie ? { cookie } : {}),
				"x-forwarded-for": "127.0.0.1",
			},
			body: body ? JSON.stringify(body) : undefined,
		}),
	);
}
const registration = {
	name: "Khách thử",
	email: "customer@example.invalid",
	password,
	contactPhone: "0900000000",
	acceptedTerms: true,
};
function cookies(response: Response) {
	return response.headers
		.getSetCookie()
		.map((x) => x.split(";")[0])
		.join("; ");
}
describe("customer auth with real SQLite sessions", () => {
	it("requires contact and consent, never signs unverified registration in", async () => {
		const app = await setup();
		try {
			expect(
				(
					await call(app, "sign-up/email", {
						...registration,
						acceptedTerms: false,
					})
				).status,
			).toBe(400);
			expect(
				(
					await call(app, "sign-up/email", {
						...registration,
						contactPhone: "invalid",
					})
				).status,
			).toBe(400);
			const response = await call(app, "sign-up/email", registration);
			expect(response.status).toBe(200);
			expect(
				(
					await call(app, "sign-in/email", {
						email: registration.email,
						password,
					})
				).status,
			).toBe(403);
			expect((await call(app, "get-session")).status).toBe(200);
			expect(await (await call(app, "get-session")).json()).toBeNull();
			expect(app.readTestMail().length).toBeGreaterThan(0);
		} finally {
			app.close();
		}
	});
	it("verifies once, persists account across restart, updates profile and revokes logout", async () => {
		const app = await setup();
		const directory = app.dataDir;
		try {
			await call(app, "sign-up/email", registration);
			const mail = app.readTestMail().find((x) => x.kind === "verify")!;
			expect(mail).toBeTruthy();
			const verified = await app.handle(new Request(mail.url));
			expect(verified.status).toBeLessThan(400);
			expect((await app.handle(new Request(mail.url))).status).toBe(400);
			const login = await call(app, "sign-in/email", {
				email: registration.email,
				password,
			});
			expect(login.status).toBe(200);
			const cookie = cookies(login);
			expect(cookie).toContain("session_token");
			// getVerifiedCustomer skips the auth stack for requests without this exact cookie name.
			expect(cookie).toMatch(/(?:^|;\s*)(?:__Secure-)?elimaz\.session_token=/);
			const session = await (
				await call(app, "get-session", undefined, cookie)
			).json();
			expect(session.user.emailVerified).toBe(true);
			expect(
				(await call(app, "update-user", { name: "Tên đã đổi" }, cookie)).status,
			).toBe(200);
			expect(
				(await call(app, "update-user", { contactPhone: "0911111111" }, cookie))
					.status,
			).toBe(400);
			app.close();
			const restarted = await createCustomerAuth({
				origin,
				dataDir: directory,
				stage: "staging",
				secret: "only-for-tests-long-secret-at-least-32-characters-2026",
			});
			try {
				expect(
					(
						await (
							await call(restarted, "get-session", undefined, cookie)
						).json()
					).user.name,
				).toBe("Tên đã đổi");
				await call(restarted, "sign-out", {}, cookie);
				expect(
					await (
						await call(restarted, "get-session", undefined, cookie)
					).json(),
				).toBeNull();
			} finally {
				restarted.close();
			}
		} finally {
			app.close();
		}
	});
	it("reset response does not enumerate users, reset token is single-use and revokes prior sessions", async () => {
		const app = await setup();
		try {
			await call(app, "sign-up/email", registration);
			await app.handle(new Request(app.readTestMail()[0].url));
			const login = await call(app, "sign-in/email", {
				email: registration.email,
				password,
			});
			const cookie = cookies(login);
			const existing = await call(app, "request-password-reset", {
				email: registration.email,
				redirectTo: origin + "/tai-khoan/dat-lai-mat-khau",
			});
			const absent = await call(app, "request-password-reset", {
				email: "absent@example.invalid",
				redirectTo: origin + "/tai-khoan/dat-lai-mat-khau",
			});
			expect(await existing.json()).toEqual(await absent.json());
			const mail = app.readTestMail().find((x) => x.kind === "reset")!;
			const url = new URL(mail.url);
			const token =
				url.searchParams.get("token") ?? url.pathname.split("/").at(-1)!;
			expect(
				(
					await call(app, "reset-password", {
						newPassword: password + "new",
						token,
					})
				).status,
			).toBe(200);
			expect(
				(
					await call(app, "reset-password", {
						newPassword: password + "again",
						token,
					})
				).status,
			).toBeGreaterThanOrEqual(400);
			expect(
				await (await call(app, "get-session", undefined, cookie)).json(),
			).toBeNull();
			expect(
				(
					await call(app, "sign-in/email", {
						email: registration.email,
						password,
					})
				).status,
			).toBe(401);
		} finally {
			app.close();
		}
	});
	it("rejects cross-origin requests and external callback redirects", async () => {
		const app = await setup();
		try {
			const response = await app.handle(
				new Request(origin + "/api/auth/sign-up/email", {
					method: "POST",
					headers: {
						origin: "https://other.invalid",
						"content-type": "application/json",
					},
					body: JSON.stringify(registration),
				}),
			);
			expect(response.status).toBe(403);
			expect(
				(
					await call(app, "sign-up/email", {
						...registration,
						callbackURL: "https://other.invalid/steal",
					})
				).status,
			).toBeGreaterThanOrEqual(400);
		} finally {
			app.close();
		}
	});
	it("rejects expired verification tokens and does not store plaintext password", async () => {
		const app = await setup();
		try {
			await call(app, "sign-up/email", registration);
			const mail = app.readTestMail()[0];
			app.expireTestVerification();
			expect((await app.handle(new Request(mail.url))).status).toBe(400);
			expect(
				(await readFile(join(app.dataDir, "customers.sqlite"))).includes(
					Buffer.from(password),
				),
			).toBe(false);
			expect(app.providers).toEqual([]);
		} finally {
			app.close();
		}
	});
	it("rate limits repeated sign-in attempts and does not expose disabled mutations", async () => {
		const app = await setup();
		try {
			const statuses = [];
			for (let i = 0; i < 12; i++)
				statuses.push(
					(
						await call(app, "sign-in/email", {
							email: "unknown@example.invalid",
							password,
						})
					).status,
				);
			expect(statuses).toContain(429);
			expect((await call(app, "delete-user", {})).status).toBe(404);
		} finally {
			app.close();
		}
	});
	it("does not merge customers by phone or reveal another customer order link", async () => {
		const app = await setup();
		try {
			await call(app, "sign-up/email", registration);
			await call(app, "sign-up/email", {
				...registration,
				email: "other@example.invalid",
			});
			const db = new Database(join(app.dataDir, "customers.sqlite"));
			try {
				const users = db
					.prepare("SELECT id,email FROM user ORDER BY email")
					.all() as { id: string; email: string }[];
				expect(users).toHaveLength(2);
				db.prepare(
					"INSERT INTO account_order_links(customerId,publicRef,createdAt) VALUES(?,?,?)",
				).run(users[0].id, "TEST-owned-order", Date.now());
				expect(app.ordersForCustomer(users[0].id)).toEqual([
					{ publicRef: "TEST-owned-order" },
				]);
				expect(app.ordersForCustomer(users[1].id)).toEqual([]);
			} finally {
				db.close();
			}
		} finally {
			app.close();
		}
	});
	it("fails closed on unknown deployment mode and malformed origin", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "elimaz-auth-config-"));
		await expect(
			createCustomerAuth({ origin, dataDir, stage: "production" as never }),
		).rejects.toThrow(/AUTH_INVALID/);
		await expect(
			createCustomerAuth({
				origin: origin + "/untrusted-path",
				dataDir,
				stage: "staging",
			}),
		).rejects.toThrow(/AUTH_INVALID/);
	});
});
