import { spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// scripts/vps/bat-email-khach.sh with stand-ins for docker, curl, id and chown: the owner's key must be saved once,
// never shown, and a web that does not come back must get its old settings back.
const KEY = "re_TestOnly_0123456789abcdef";
const OLD =
	"APP_ORIGIN=https://web.elimaz.com.vn\nCOMMERCE_SOURCE=crm\nMAIL_FROM='cu <cu@x.vn>'\nCRM_SERVICE_KEY=giu-nguyen";
const DOCKER = `echo "$1" >>"$T/docker.log"
case $1 in
inspect)
	if [ -n "$HONG" ] && grep -q "^MAIL_API_KEY=" "$T/data/app.env"; then echo unhealthy; else echo healthy; fi ;;
exec)
	case $3 in
	id) echo 10001 ;;
	node) [ -z "$NODE_HONG" ] ;;
	sh) exec env -i PATH="$PATH" sh -c "$(printf %s "$5" | sed "s#/data/#$T/data/#g; s#/app/[.]next#$T/web#g")" ;;
	esac ;;
esac`;

function setup(app = OLD) {
	const root = mkdtempSync(join(tmpdir(), "bat-email-"));
	const bin = join(root, "bin"),
		data = join(root, "data");
	for (const d of [bin, data, join(root, "web/server/app/tai-khoan/ctv")])
		mkdirSync(d, { recursive: true });
	const env = join(data, "app.env");
	writeFileSync(env, app);
	chmodSync(env, 0o640);
	const tool = (name: string, body: string) => {
		writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	tool("id", "echo 0");
	tool("chown", 'echo "$*" >>"$T/chown.log"');
	tool(
		"curl",
		'echo "$*" >>"$T/curl.args"; cat >"$T/curl.stdin"; printf "$' +
			'{CURL_CODE:-200}"',
	);
	tool("docker", DOCKER);
	const keyFile = join(root, "key");
	const run = (args: string[], key: string, extra = {}) => {
		writeFileSync(keyFile, key);
		const r = spawnSync("bash", ["scripts/vps/bat-email-khach.sh", ...args], {
			encoding: "utf8",
			env: {
				...process.env,
				PATH: `${bin}:${process.env.PATH}`,
				T: root,
				APP_ENV: env,
				KEEP: join(root, "lui"),
				KEY_FROM: keyFile,
				TRIES: "2",
				PAUSE: "0",
				...extra,
			},
		});
		return { code: r.status, out: r.stdout + r.stderr };
	};
	const read = (f = env) => readFileSync(f, "utf8");
	const loaded = (name: string) =>
		spawnSync("sh", ["-c", `. "${env}"; printf %s "$${name}"`], {
			encoding: "utf8",
			env: { ...process.env, [name]: "" },
		}).stdout;
	return { root, env, run, read, loaded };
}

describe("bat-email-khach.sh", () => {
	it("saves the key and what goes with it, shows no secret, keeps every other setting", () => {
		const s = setup();
		const r = s.run([], KEY + "\n");
		expect(r.out).toContain("XONG");
		expect(r.code).toBe(0);
		expect(s.loaded("MAIL_API_KEY")).toBe(KEY);
		expect(s.loaded("MAIL_PROVIDER")).toBe("resend");
		expect(s.loaded("MAIL_FROM")).toBe("ELIMAZ <no-reply@mail.elimaz.com.vn>");
		expect(s.loaded("AUTH_SECRET")).toMatch(/^[0-9a-f]{64}$/);
		expect(s.loaded("BIRTHDAY_SCHEDULER")).toBe("off");
		expect(s.loaded("CRM_SERVICE_KEY")).toBe("giu-nguyen");
		expect(s.loaded("AFFILIATE_ENABLED")).toBe("");
		expect(s.read().match(/^MAIL_FROM=/gm)).toHaveLength(1);
		for (const secret of [KEY, s.loaded("AUTH_SECRET"), "giu-nguyen"])
			expect(r.out).not.toContain(secret);
		// The key reaches curl on stdin only: arguments are readable by every process on the machine.
		expect(s.read(join(s.root, "curl.args"))).not.toContain(KEY);
		expect(s.read(join(s.root, "curl.stdin"))).toContain(KEY);
		expect(statSync(s.env).mode & 0o777).toBe(0o400);
		expect(s.read(join(s.root, "chown.log"))).toMatch(/^10001:0 /);
		expect(readdirSync(join(s.root, "data"))).toEqual(["app.env"]);
	});
	it("run again: Enter keeps the key and the session secret; --bat-ctv adds the programme", () => {
		const s = setup();
		s.run([], KEY);
		const secret = s.loaded("AUTH_SECRET");
		const r = s.run(["--bat-ctv"], "\n");
		expect(r.code).toBe(0);
		expect(s.loaded("MAIL_API_KEY")).toBe(KEY);
		expect(s.loaded("AUTH_SECRET")).toBe(secret);
		expect(s.loaded("AFFILIATE_ENABLED")).toBe("1");
		expect(s.loaded("AFFILIATE_COOKIE_SECRET")).toMatch(/^[0-9a-f]{48}$/);
		expect(s.read().match(/^AUTH_SECRET=/gm)).toHaveLength(1);
	});
	it("a web that does not come back, or still refuses accounts, gets its old settings back", () => {
		for (const broken of [{ HONG: "1" }, { NODE_HONG: "1" }]) {
			const s = setup();
			const r = s.run([], KEY, broken);
			expect(r.code).not.toBe(0);
			expect(r.out).toContain("Đã trả lại như trước");
			expect(s.read()).toBe(OLD);
			expect(statSync(s.env).mode & 0o777).toBe(0o640);
			expect(r.out).not.toContain(KEY);
			expect(existsSync(join(s.root, "lui/.dang-chay"))).toBe(false);
		}
	});
	it("changes nothing for a wrong key, a refused key, no answer, or another site", () => {
		const cases: [string, Record<string, string>, string][] = [
			["sai", {}, OLD],
			["re_abc'; echo x; '0123456789abcdef", {}, OLD],
			["", {}, OLD],
			[KEY, { CURL_CODE: "401" }, OLD],
			[KEY, { CURL_CODE: "403" }, OLD],
			[KEY, { CURL_CODE: "000" }, OLD],
			[KEY, {}, OLD.replace("web.elimaz", "elimaz")],
		];
		for (const [key, extra, app] of cases) {
			const s = setup(app);
			const r = s.run([], key, extra);
			expect(r.code).not.toBe(0);
			expect(s.read()).toBe(app);
			expect(s.read(join(s.root, "docker.log"))).not.toContain("restart");
		}
	});
	it("--kiem names what is missing and shows no value", () => {
		const s = setup();
		const r = s.run(["--kiem"], "");
		expect(r.code).toBe(0);
		expect(r.out).toMatch(/THIẾU\s+MAIL_API_KEY/);
		expect(r.out).toMatch(/THIẾU\s+AUTH_SECRET/);
		expect(r.out).toMatch(/có\s+APP_ORIGIN/);
		expect(r.out).toMatch(/có\s+trang \/tai-khoan\/ctv/);
		expect(r.out).not.toContain("giu-nguyen");
		expect(s.read()).toBe(OLD);
	});
});
