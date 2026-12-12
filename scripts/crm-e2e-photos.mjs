// Task 218: the fixture photos into a test CRM, for .github/workflows/crm-integration-e2e.yml only. `crm seed-web-fixture`
// seeds models and variants but not photos ("ảnh chưa seed"), and the website hides or degrades models without one (home
// banner slides, menu pictures, galleries). This does what staff do in the console, through the CRM's own API: ask an
// upload URL (POST /api/v1/files/uploads, purpose product_image), PUT the bytes, complete, wait for the imager to make
// it ready, then attach it to the model with its colour (POST /api/v1/catalog/products/{id}/images).
//
//   node scripts/crm-e2e-photos.mjs --file <fixture.json> --api http://127.0.0.1:4197 \
//     --token-url http://127.0.0.1:4195/token --email e2e-owner@elimaz.test --origin http://localhost:4192
//
// The staff token comes from the CRM's dev Access token server (tools/devaccess, never in production) and is never
// printed. A model that already has photos is left as it is, so a second run adds nothing. Photos are the fixture's
// own files (public/media/fixture), checked against the sha256 of the exported file first.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
for (const k of ["file", "api", "token-url", "email", "origin"])
	if (!args[k]) throw new Error(`crm-e2e-photos: --${k} is required`);
const api = args.api.replace(/\/+$/, "");
const fixture = JSON.parse(readFileSync(args.file, "utf8"));
const root = resolve(args["images-root"] ?? ".");

const tokenRes = await fetch(`${args["token-url"]}?email=${encodeURIComponent(args.email)}`);
if (!tokenRes.ok) throw new Error(`crm-e2e-photos: token server answered ${tokenRes.status}`);
const token = (await tokenRes.text()).trim();

async function call(method, path, body) {
	const headers = { "Cf-Access-Jwt-Assertion": token, Accept: "application/json" };
	if (method !== "GET") {
		// The CRM's CSRF guard: every write carries the console Origin and a JSON content type, even without a body.
		headers.Origin = args.origin;
		headers["Idempotency-Key"] = randomUUID().replaceAll("-", "");
		headers["Content-Type"] = "application/json";
	}
	const res = await fetch(api + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`crm-e2e-photos: ${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
	return text ? JSON.parse(text) : null;
}

// E2E_S3_CONNECT_TO="seaweedfs:8333=127.0.0.1:8733": the CRM runs in docker (scripts/crm-e2e-local), so its presigned
// upload URLs name the compose host `seaweedfs`; connect to the published port but keep that Host (the signature covers it).
const connectTo = (process.env.E2E_S3_CONNECT_TO ?? "").trim();
async function putBytes(url, headers, bytes) {
	if (!connectTo) return (await fetch(url, { method: "PUT", headers, body: bytes })).status;
	const [from, to] = connectTo.split("=");
	const u = new URL(url);
	if (u.host !== from) return (await fetch(url, { method: "PUT", headers, body: bytes })).status;
	const { request } = await import("node:http");
	const [host, port] = to.split(":");
	return await new Promise((resolveStatus, reject) => {
		const req = request(
			{ host, port: Number(port), path: u.pathname + u.search, method: "PUT",
				headers: { ...headers, Host: u.host, "Content-Length": bytes.length } },
			(res) => { res.resume(); res.on("end", () => resolveStatus(res.statusCode ?? 0)); },
		);
		req.on("error", reject);
		req.end(bytes);
	});
}

const types = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
async function upload(image) {
	const bytes = readFileSync(resolve(root, image.file));
	const sha = createHash("sha256").update(bytes).digest("hex");
	if (sha !== image.sha256) throw new Error(`crm-e2e-photos: ${image.file} does not match its sha256`);
	const ext = image.file.slice(image.file.lastIndexOf(".")).toLowerCase();
	const up = await call("POST", "/api/v1/files/uploads", {
		purpose: "product_image",
		fileName: basename(image.file),
		contentType: types[ext],
		sizeBytes: bytes.length,
	});
	const putStatus = await putBytes(up.putUrl, up.headers ?? {}, bytes);
	if (putStatus < 200 || putStatus > 299) throw new Error(`crm-e2e-photos: PUT ${image.file} → ${putStatus}`);
	await call("POST", `/api/v1/files/${up.fileId}/complete`);
	for (const deadline = Date.now() + 180_000; Date.now() < deadline; ) {
		const f = await call("GET", `/api/v1/files/${up.fileId}`);
		if (f.status === "ready") return up.fileId;
		if (f.status === "rejected" || f.status === "lost")
			throw new Error(`crm-e2e-photos: ${image.file} ${f.status}`);
		await new Promise((r) => setTimeout(r, 1000));
	}
	throw new Error(`crm-e2e-photos: ${image.file} not ready after 180 s (is the imager running?)`);
}

let attached = 0;
for (const p of fixture.products) {
	if (!p.images.length) continue;
	let product = await call("GET", `/api/v1/catalog/products/${p.id}`);
	if (product.images.length) continue;
	for (const image of [...p.images].sort((a, b) => a.position - b.position)) {
		const fileId = await upload(image);
		product = await call("POST", `/api/v1/catalog/products/${p.id}/images`, {
			productVersion: product.version,
			fileId,
			...(image.color ? { color: image.color } : {}),
		});
		attached++;
	}
}
console.log(`crm-e2e-photos: ${attached} photos attached`);
