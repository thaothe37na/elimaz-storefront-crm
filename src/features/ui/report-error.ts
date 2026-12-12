// Tell the staff chat that a page broke for a shopper (server side throttles). Best effort, never throws.
export function reportClientError(error: Error & { digest?: string }) {
	try {
		const body = JSON.stringify({
			kind: error.name || "Error",
			message: error.message,
			digest: error.digest,
			path: location.pathname,
		});
		const blob = new Blob([body], { type: "application/json" });
		if (!navigator.sendBeacon?.("/api/client-error", blob))
			void fetch("/api/client-error", {
				method: "POST",
				body,
				headers: { "Content-Type": "application/json" },
				keepalive: true,
			}).catch(() => {});
	} catch {
		// Reporting must never break the error page itself.
	}
}
