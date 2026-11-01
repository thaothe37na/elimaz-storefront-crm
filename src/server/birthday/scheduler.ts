import { reportError } from "../notify/errors";
import { runGiftsNow } from "./service";

/**
 * Runs the birthday gift every 15 minutes between 09:00 and 21:00 Vietnam time, so gifts arrive in the daytime. The
 * run itself is idempotent and locked across processes (old and new container during a deploy). BIRTHDAY_SCHEDULER=off
 * stops it (tests; staff can still press "Gửi ngay" in the admin).
 */
let started = false;
export function startBirthdayScheduler(env = process.env) {
	if (started || env.BIRTHDAY_SCHEDULER === "off") return;
	started = true;
	const tick = () => {
		const hour = new Date(Date.now() + 7 * 3600000).getUTCHours();
		if (hour < 9 || hour >= 21) return;
		runGiftsNow()
			.then((run) => {
				if (run.failed.length && run.failed[0] !== "ANOTHER_RUN_IN_PROGRESS")
					reportError({
						source: "process",
						kind: "BirthdayGift",
						message: run.failed.slice(0, 5).join(" | "),
					});
			})
			.catch((e) =>
				reportError({
					source: "process",
					kind: "BirthdayGift",
					message: e instanceof Error ? e.message : String(e),
				}),
			);
	};
	setTimeout(tick, 60000).unref();
	setInterval(tick, 15 * 60000).unref();
}
