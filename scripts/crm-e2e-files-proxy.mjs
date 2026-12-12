// Task 218, .github/workflows/crm-integration-e2e.yml only: the CRM's public photos over HTTPS on the runner. The website
// accepts only https photo URLs from CRM_FILES_ORIGIN (src/server/crm/mapping.ts); the CI CRM writes its photos to
// SeaweedFS (127.0.0.1:8333, bucket crm-public), which in the CRM's dev compose has no anonymous read. This proxy listens
// on FILES_PROXY_PORT with a certificate made on the runner and answers GET/HEAD of /crm-public/… by reading SeaweedFS
// with AWS Signature V4 as a read-only identity (crm-filesync of the CRM's docker/seaweedfs/s3.json, dev-only keys,
// read on crm-public only). Never used outside CI.
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

const env = (k) => {
	const v = process.env[k];
	if (!v) throw new Error(`crm-e2e-files-proxy: ${k} is required`);
	return v;
};
const tls = env("FILES_PROXY_TLS_DIR");
const port = Number(env("FILES_PROXY_PORT"));
const upstream = new URL(env("FILES_PROXY_UPSTREAM")); // http://127.0.0.1:8333
const accessKey = env("FILES_PROXY_ACCESS_KEY");
const secretKey = env("FILES_PROXY_SECRET_KEY");
const region = "us-east-1";

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const hmac = (k, s) => createHmac("sha256", k).update(s).digest();

function signedHeaders(method, path) {
	const now = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
	const day = now.slice(0, 8);
	const host = upstream.host;
	const payload = "UNSIGNED-PAYLOAD";
	const canonical = [
		method,
		path,
		"",
		`host:${host}\nx-amz-content-sha256:${payload}\nx-amz-date:${now}\n`,
		"host;x-amz-content-sha256;x-amz-date",
		payload,
	].join("\n");
	const scope = `${day}/${region}/s3/aws4_request`;
	const toSign = ["AWS4-HMAC-SHA256", now, scope, sha256(canonical)].join("\n");
	let key = hmac(`AWS4${secretKey}`, day);
	for (const part of [region, "s3", "aws4_request"]) key = hmac(key, part);
	const signature = createHmac("sha256", key).update(toSign).digest("hex");
	return {
		host,
		"x-amz-content-sha256": payload,
		"x-amz-date": now,
		authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=${signature}`,
	};
}

https
	.createServer(
		{
			key: readFileSync(`${tls}/key.pem`),
			cert: readFileSync(`${tls}/cert.pem`),
		},
		(req, res) => {
			const path = new URL(req.url ?? "/", "https://x").pathname;
			if (
				(req.method !== "GET" && req.method !== "HEAD") ||
				!/^\/crm-public\/[A-Za-z0-9._\-/]+$/.test(path) ||
				path.includes("..")
			) {
				res.writeHead(404);
				return res.end();
			}
			const up = http.request(
				{
					host: upstream.hostname,
					port: upstream.port,
					path,
					method: req.method,
					headers: signedHeaders(req.method, path),
				},
				(r) => {
					res.writeHead(r.statusCode ?? 502, {
						"content-type": r.headers["content-type"] ?? "application/octet-stream",
						...(r.headers["content-length"]
							? { "content-length": r.headers["content-length"] }
							: {}),
						"cache-control": "public, max-age=3600",
					});
					r.pipe(res);
				},
			);
			up.on("error", () => {
				res.writeHead(502);
				res.end();
			});
			up.end();
		},
	)
	.listen(port, "127.0.0.1", () =>
		console.log(`crm-e2e-files-proxy: https://127.0.0.1:${port} → ${upstream.origin}`),
	);
