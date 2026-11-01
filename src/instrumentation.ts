import type { Instrumentation } from "next";

// Server code errors reach the ELIMAZ Telegram chat (owner 31/10), throttled in server/notify/errors.ts.
// Node runtime only: the proxy (edge-like) path has no Telegram access and nothing worth reporting.

export async function register() {
	if (process.env.NEXT_RUNTIME !== "nodejs") return;
	const { reportError, errorKind, errorMessage } = await import(
		"./server/notify/errors"
	);
	// Promise rejections nobody awaited (background sync, fire-and-forget work) never reach onRequestError.
	process.on("unhandledRejection", (reason) => {
		console.error("[unhandledRejection]", errorKind(reason));
		reportError({
			source: "process",
			kind: errorKind(reason),
			message: errorMessage(reason),
		});
	});
	process.on("uncaughtExceptionMonitor", (err) => {
		reportError({
			source: "process",
			kind: errorKind(err),
			message: errorMessage(err),
		});
	});
	// Birthday gifts (owner 01/11/2026): daily Nhanh campaign + Zalo/email, see server/birthday/scheduler.ts.
	const { startBirthdayScheduler } = await import(
		"./server/birthday/scheduler"
	);
	startBirthdayScheduler();
}

export const onRequestError: Instrumentation.onRequestError = async (
	err,
	request,
	context,
) => {
	if (process.env.NEXT_RUNTIME !== "nodejs") return;
	const { reportError, errorKind, errorMessage, errorDigest } = await import(
		"./server/notify/errors"
	);
	reportError({
		source: "server",
		kind: errorKind(err),
		path: `${request.method} ${request.path}`,
		route: `${context.routeType} ${context.routePath}`,
		message: errorMessage(err),
		digest: errorDigest(err),
	});
};
