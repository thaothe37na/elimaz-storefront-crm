// https://web.localhost:<port> in front of the web server, as Cloudflare and Caddy are on the server (test certificate).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [port, target] = process.argv.slice(2).map(Number);
const dir = mkdtempSync(join(tmpdir(), "https-gia-"));
const [key, cert] = [join(dir, "k.pem"), join(dir, "c.pem")];
execFileSync(
	"openssl",
	[
		"req",
		"-x509",
		"-newkey",
		"rsa:2048",
		"-nodes",
		"-days",
		"2",
		"-subj",
		"/CN=web.localhost",
		"-keyout",
		key,
		"-out",
		cert,
	],
	{ stdio: "ignore" },
);
createServer(
	{ key: readFileSync(key), cert: readFileSync(cert) },
	(req, res) => {
		const up = request(
			{
				host: "127.0.0.1",
				port: target,
				path: req.url,
				method: req.method,
				headers: {
					...req.headers,
					"x-forwarded-proto": "https",
					"cf-connecting-ip": req.headers["x-thu-ip"] ?? "203.0.113.1",
				},
			},
			(r) => {
				res.writeHead(r.statusCode, r.headers);
				r.pipe(res);
			},
		);
		up.on("error", () => res.writeHead(502).end());
		req.pipe(up);
	},
).listen(port, "127.0.0.1");
