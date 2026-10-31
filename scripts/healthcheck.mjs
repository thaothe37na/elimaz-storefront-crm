// Container health (Docker HEALTHCHECK and Coolify's rolling update, 31/10/2026): a new version only takes traffic,
// and the old one is only stopped, once this passes. Same check as /api/health?live: the data volume is usable.
const port = process.env.PORT ?? "4175";
fetch(`http://127.0.0.1:${port}/api/health?live`, {
	signal: AbortSignal.timeout(5000),
})
	.then((response) => process.exit(response.ok ? 0 : 1))
	.catch(() => process.exit(1));
