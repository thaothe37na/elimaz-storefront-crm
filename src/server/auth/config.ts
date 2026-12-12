import { createHash, randomBytes } from "node:crypto";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { captcha } from "better-auth/plugins/captcha";
import Database from "better-sqlite3";
import { z } from "zod";
import { createMailSender, readMailSettings } from "../mail/transport";
import { turnstileSecret } from "../security/human-check";

const phone = z.string().regex(/^0\d{9}$/);
const name = z.string().trim().min(2).max(100);
const hash = (value: string) =>
	createHash("sha256").update(value).digest("hex");
type Config = {
	origin: string;
	dataDir: string;
	stage: "staging" | "live";
	secret?: string;
	google?: { clientId: string; clientSecret: string };
	facebook?: { clientId: string; clientSecret: string };
	sendMail?: (mail: TestMail) => Promise<void>;
};
type TestMail = {
	id: string;
	kind: "verify" | "reset";
	email: string;
	url: string;
	createdAt: number;
};
export async function createCustomerAuth(config: Config) {
	if (!["staging", "live"].includes(config.stage))
		throw new Error("AUTH_INVALID_STAGE");
	const url = new URL(config.origin),
		dataDir = resolve(config.dataDir);
	if (url.origin !== config.origin || url.username || url.password)
		throw new Error("AUTH_INVALID_ORIGIN");
	const testSink =
		config.stage === "staging" &&
		["localhost", "127.0.0.1"].includes(url.hostname);
	if (
		!testSink &&
		(!config.sendMail || !config.secret || url.protocol !== "https:")
	)
		throw new Error("AUTH_LIVE_CONFIG_REQUIRED");
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const secretFile = join(dataDir, "auth.secret");
	let secret = config.secret;
	if (!secret) {
		if (!existsSync(secretFile)) {
			try {
				writeFileSync(secretFile, randomBytes(48).toString("base64url"), {
					mode: 0o600,
					flag: "wx",
				});
			} catch (e) {
				if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
			}
		}
		secret = readFileSync(secretFile, "utf8");
	}
	if (secret.length < 32) throw new Error("AUTH_SECRET_TOO_SHORT");
	const dbFile = join(dataDir, "customers.sqlite"),
		db = new Database(dbFile, { timeout: 5000 });
	chmodSync(dbFile, 0o600);
	db.pragma("journal_mode=WAL");
	db.pragma("synchronous=FULL");
	db.pragma("foreign_keys=ON");
	db.exec(
		"CREATE TABLE IF NOT EXISTS email_outbox (id TEXT PRIMARY KEY, kind TEXT NOT NULL, email TEXT NOT NULL, url TEXT NOT NULL, createdAt INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS email_token_use (hash TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL, consumedAt INTEGER);",
	);
	async function deliver(
		kind: TestMail["kind"],
		email: string,
		link: string,
		token: string,
	) {
		const mail = {
			id: randomBytes(16).toString("hex"),
			kind,
			email,
			url: link,
			createdAt: Date.now(),
		};
		if (kind === "verify")
			db.prepare(
				"INSERT INTO email_token_use(hash,expiresAt,consumedAt) VALUES(?,?,NULL) ON CONFLICT(hash) DO NOTHING",
			).run(hash(token), Date.now() + 3600000);
		if (testSink) {
			db.prepare(
				"INSERT INTO email_outbox(id,kind,email,url,createdAt) VALUES(?,?,?,?,?)",
			).run(mail.id, kind, email, link, mail.createdAt);
		} else await config.sendMail!(mail);
	}
	const socialProviders = {
		...(config.google ? { google: config.google } : {}),
		...(config.facebook ? { facebook: config.facebook } : {}),
	};
	const auth = betterAuth({
		appName: "ELIMAZ",
		baseURL: config.origin,
		basePath: "/api/auth",
		secret,
		database: db,
		trustedOrigins: [config.origin],
		logger: { disabled: true },
		emailAndPassword: {
			enabled: true,
			requireEmailVerification: true,
			autoSignIn: false,
			minPasswordLength: 8,
			maxPasswordLength: 128,
			resetPasswordTokenExpiresIn: 1800,
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: async ({ user, url, token }) =>
				deliver("reset", user.email, url, token),
		},
		emailVerification: {
			sendOnSignUp: true,
			sendOnSignIn: false,
			autoSignInAfterVerification: false,
			expiresIn: 3600,
			sendVerificationEmail: async ({ user, url, token }) =>
				deliver("verify", user.email, url, token),
		},
		user: {
			additionalFields: {
				contactPhone: {
					type: "string",
					required: false,
					input: true,
					validator: { input: phone },
				},
				acceptedTerms: { type: "boolean", required: false, input: true },
			},
		},
		session: {
			expiresIn: 60 * 60 * 24 * 7,
			updateAge: 60 * 60 * 24,
			cookieCache: { enabled: false },
		},
		account: {
			accountLinking: {
				enabled: true,
				disableImplicitLinking: true,
				requireLocalEmailVerified: true,
				trustedProviders: [],
			},
		},
		rateLimit: {
			enabled: true,
			storage: "database",
			window: 60,
			max: 100,
			customRules: {
				"/sign-in/email": { window: 60, max: 10 },
				"/sign-up/email": { window: 60, max: 5 },
				"/request-password-reset": { window: 60, max: 3 },
				"/send-verification-email": { window: 60, max: 3 },
			},
		},
		advanced: {
			// The shop is reached only through Cloudflare (Caddy refuses other peers since 31/10/2026), which sets the
			// visitor's address in CF-Connecting-IP. Without this, rate limits keyed on Cloudflare's edge address or one
			// shared bucket, so one abuser could lock every customer out of signing in.
			ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
			cookiePrefix: "elimaz",
			defaultCookieAttributes: {
				httpOnly: true,
				sameSite: "lax",
				secure: url.protocol === "https:",
			},
		},
		socialProviders,
		// "Tôi là con người" on sign-in, sign-up and password e-mails (Cloudflare Turnstile, x-captcha-response
		// header); off until TURNSTILE_SECRET_KEY is configured.
		plugins: turnstileSecret()
			? [
					captcha({
						provider: "cloudflare-turnstile",
						secretKey: turnstileSecret() as string,
						endpoints: [
							"/sign-up/email",
							"/sign-in/email",
							"/request-password-reset",
							"/send-verification-email",
						],
					}),
				]
			: [],
		hooks: {
			before: createAuthMiddleware(async (ctx) => {
				for (const key of [
					"callbackURL",
					"redirectTo",
					"errorCallbackURL",
					"newUserCallbackURL",
				]) {
					const value = ctx.body?.[key] ?? ctx.query?.[key];
					if (value !== undefined) {
						try {
							if (
								typeof value !== "string" ||
								new URL(value, config.origin).origin !== config.origin
							)
								throw new Error();
						} catch {
							throw new APIError("BAD_REQUEST", {
								code: "INVALID_CALLBACK_URL",
								message: "Invalid callback URL",
							});
						}
					}
				}

				if (
					ctx.path === "/sign-up/email" &&
					(!name.safeParse(ctx.body?.name).success ||
						!phone.safeParse(ctx.body?.contactPhone).success ||
						ctx.body?.acceptedTerms !== true)
				)
					throw new APIError("BAD_REQUEST", {
						code: "INVALID_REGISTRATION",
						message: "Invalid registration fields",
					});
				if (ctx.path === "/update-user") {
					if (
						ctx.body?.acceptedTerms !== undefined &&
						ctx.body.acceptedTerms !== true
					)
						throw new APIError("BAD_REQUEST", {
							code: "INVALID_CONSENT",
							message: "Invalid consent",
						});
					const keys = Object.keys(ctx.body ?? {});
					if (
						keys.some(
							(k) => !["name", "contactPhone", "acceptedTerms"].includes(k),
						)
					)
						throw new APIError("BAD_REQUEST", {
							code: "PROFILE_FIELD_READ_ONLY",
							message: "Read-only profile field",
						});
					if (
						ctx.body?.name !== undefined &&
						!name.safeParse(ctx.body.name).success
					)
						throw new APIError("BAD_REQUEST", {
							code: "INVALID_NAME",
							message: "Invalid name",
						});
					if (ctx.body?.contactPhone !== undefined) {
						const session = await auth.api.getSession({
							headers: ctx.headers ?? new Headers(),
						});
						if (
							!session ||
							session.user.contactPhone ||
							!phone.safeParse(ctx.body.contactPhone).success ||
							ctx.body.acceptedTerms !== true
						)
							throw new APIError("BAD_REQUEST", {
								code: "PROFILE_FIELD_READ_ONLY",
								message: "Read-only contact field",
							});
					}
				}
			}),
		},
	});
	const migrations = await getMigrations(auth.options);
	if (migrations.unsafeChanges.length || migrations.schemaProblems.length)
		throw new Error("UNSAFE_AUTH_MIGRATION");
	if (
		migrations.toBeAdded.length ||
		migrations.toBeCreated.length ||
		migrations.toBeAddedIndexes.length
	) {
		if (
			db
				.prepare(
					"SELECT 1 FROM sqlite_master WHERE type='table' AND name='user'",
				)
				.get()
		)
			await db.backup(
				join(dataDir, "customers-before-migration-" + Date.now() + ".sqlite"),
			);
		await migrations.runMigrations();
	}
	async function handle(request: Request) {
		const path = new URL(request.url).pathname.slice("/api/auth/".length);
		const allowed = [
			"sign-up/email",
			"sign-in/email",
			"sign-in/social",
			"get-session",
			"sign-out",
			"send-verification-email",
			"verify-email",
			"request-password-reset",
			"reset-password",
			"update-user",
			"callback/google",
			"callback/facebook",
			"error",
		];
		const headers = {
			"Cache-Control": "private, no-store",
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "no-referrer",
		};
		const fail = (code: string, status: number) =>
			Response.json({ code, message: code }, { status, headers });
		if (!allowed.includes(path) && !path.startsWith("reset-password/"))
			return fail("NOT_FOUND", 404);
		if (request.method === "POST") {
			if (
				request.headers.get("origin") !== config.origin &&
				!path.startsWith("callback/")
			)
				return fail("ORIGIN_NOT_ALLOWED", 403);
			const reader = request.body?.getReader();
			let length = 0;
			const parts: Uint8Array[] = [];
			if (reader)
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					length += value.byteLength;
					if (length > 16384) {
						void reader.cancel();
						return fail("PAYLOAD_TOO_LARGE", 413);
					}
					parts.push(value);
				}
			request = new Request(request.url, {
				method: request.method,
				headers: request.headers,
				body: Buffer.concat(parts).toString("utf8"),
			});
		}
		if (path === "verify-email") {
			const token = new URL(request.url).searchParams.get("token");
			// A customer opening a used/expired email link sees the design state, not raw JSON.
			const browser = request.headers.get("accept")?.includes("text/html");
			const expired = () =>
				browser
					? new Response(null, {
							status: 303,
							headers: {
								...headers,
								Location: `${config.origin}/tai-khoan/xac-minh?state=expired`,
							},
						})
					: fail("INVALID_TOKEN", 400);
			if (!token || token.length > 4096) return expired();
			const updated = db
				.prepare(
					"UPDATE email_token_use SET consumedAt=? WHERE hash=? AND consumedAt IS NULL AND expiresAt>?",
				)
				.run(Date.now(), hash(token), Date.now());
			if (updated.changes !== 1) return expired();
		}
		const response = await auth.handler(request);
		const h = new Headers(response.headers);
		for (const [key, value] of Object.entries(headers)) h.set(key, value);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: h,
		});
	}
	db.exec(
		"CREATE TABLE IF NOT EXISTS account_order_links (customerId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, publicRef TEXT NOT NULL, createdAt INTEGER NOT NULL, PRIMARY KEY(customerId,publicRef));",
	);
	return {
		auth,
		handle,
		dataDir,
		ordersForCustomer: (customerId: string) =>
			db
				.prepare(
					"SELECT publicRef FROM account_order_links WHERE customerId=? ORDER BY createdAt DESC",
				)
				.all(customerId) as { publicRef: string }[],
		providers: Object.keys(socialProviders),
		readTestMail: (): TestMail[] => {
			if (!testSink) throw new Error("TEST_SINK_DISABLED");
			return db
				.prepare("SELECT * FROM email_outbox ORDER BY createdAt,id")
				.all() as TestMail[];
		},
		expireTestVerification: () => {
			if (!testSink) throw new Error("TEST_SINK_DISABLED");
			db.prepare("UPDATE email_token_use SET expiresAt=0").run();
		},
		close: () => {
			if (db.open) db.close();
		},
	};
}
/**
 * Customer accounts need verification/reset email, a session secret and HTTPS (loopback staging uses the test
 * sink). Until a mail provider is configured the account pages show a notice instead of failing.
 */
export function customerAuthAvailable() {
	const origin = process.env.APP_ORIGIN ?? "http://127.0.0.1:4175";
	let url: URL;
	try {
		url = new URL(origin);
	} catch {
		return false;
	}
	if (
		process.env.DEPLOYMENT_STAGE !== "live" &&
		["localhost", "127.0.0.1"].includes(url.hostname)
	)
		return true;
	return (
		!!readMailSettings() &&
		!!process.env.AUTH_SECRET &&
		url.protocol === "https:"
	);
}
let singleton: ReturnType<typeof createCustomerAuth> | undefined;
export function getCustomerAuth() {
	if (!["staging", "live"].includes(process.env.DEPLOYMENT_STAGE ?? "staging"))
		throw new Error("AUTH_INVALID_STAGE");
	if (!singleton) {
		const mailSettings = readMailSettings();
		const mail = mailSettings ? createMailSender(mailSettings) : null;
		singleton = createCustomerAuth({
			origin: process.env.APP_ORIGIN ?? "http://127.0.0.1:4175",
			dataDir: resolve(
				process.env.AUTH_DATA_DIR ??
					process.env.FIXTURE_DATA_DIR ??
					".fixture-data",
			),
			stage: process.env.DEPLOYMENT_STAGE === "live" ? "live" : "staging",
			secret: process.env.AUTH_SECRET,
			// Real delivery when a mail provider is configured; loopback staging keeps the private test sink.
			...(mail
				? {
						sendMail: (m: TestMail) =>
							mail({ kind: m.kind, email: m.email, url: m.url }),
					}
				: {}),
			google:
				process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
					? {
							clientId: process.env.GOOGLE_CLIENT_ID,
							clientSecret: process.env.GOOGLE_CLIENT_SECRET,
						}
					: undefined,
			facebook:
				process.env.FACEBOOK_CLIENT_ID && process.env.FACEBOOK_CLIENT_SECRET
					? {
							clientId: process.env.FACEBOOK_CLIENT_ID,
							clientSecret: process.env.FACEBOOK_CLIENT_SECRET,
						}
					: undefined,
		});
	}
	return singleton;
}
