import type { Issuer } from "./issuer";
import { dueGift, isoDay, shortDay, vnDay } from "./rules";
import type { Senders } from "./send";
import type { BirthdayStore, GiftRow } from "./store";

/**
 * The daily gift run: birthdays whose sending day has come get a code from a Nhanh campaign made for that day, the
 * code is marked "đã tặng" in Nhanh, then sent by Zalo and/or email. Safe to run any number of times: a birthday year
 * gets one gift, a campaign is found by its name before one is created, and codes are handed out inside a
 * transaction. Gifts used on the website are marked used in Nhanh here, so the code cannot be used again at the shop.
 */
export type GiftRun = {
	due: number;
	given: number;
	sent: { zalo: number; mail: number };
	failed: string[];
	/** Due today but no website order of theirs has been delivered yet. */
	waitingDelivery?: number;
};
const errText = (e: unknown) =>
	(e instanceof Error ? e.message : String(e)).slice(0, 80);

export async function runBirthdayGifts(deps: {
	store: BirthdayStore;
	issuer: () => Issuer;
	senders: Senders;
	origin: string;
	/** Of these phones, the ones with a delivered website order (deliveredPhones); the others wait. */
	delivered: (phones: string[]) => Set<string>;
	now?: number;
}): Promise<GiftRun> {
	const { store, senders, origin } = deps;
	const now = deps.now ?? Date.now();
	const run: GiftRun = {
		due: 0,
		given: 0,
		sent: { zalo: 0, mail: 0 },
		failed: [],
	};
	if (!store.lock("gifts", now, 10 * 60000)) {
		run.failed.push("ANOTHER_RUN_IN_PROGRESS");
		return run;
	}
	try {
		const settings = store.settings();
		const today = vnDay(now);
		let issuer: Issuer | undefined;
		const getIssuer = () => (issuer ??= deps.issuer());
		if (settings.enabled) {
			const reached = store.savedBirthdays().flatMap((b) => {
				if (b.day === null || b.month === null) return [];
				const gift = dueGift(
					{ day: b.day, month: b.month, savedDay: vnDay(b.created_at) },
					today,
					settings,
				);
				return gift && !store.gift(b.phone, gift.year) ? [{ b, gift }] : [];
			});
			// Only customers who received a website order; the others are tried again on every run until the birthday.
			const delivered = reached.length
				? deps.delivered(reached.map((d) => d.b.phone))
				: new Set<string>();
			const due = reached.filter((d) => delivered.has(d.b.phone));
			run.due = due.length;
			run.waitingDelivery = reached.length - due.length;
			// One campaign per sending day and window (a late run can mix windows).
			const groups = new Map<number, typeof due>();
			for (const d of due)
				groups.set(d.gift.validTo, [...(groups.get(d.gift.validTo) ?? []), d]);
			for (const [validTo, list] of groups) {
				let waiting = list;
				for (let n = 1; waiting.length && n <= 5; n++) {
					const key = `${isoDay(today)}~${isoDay(validTo)}~${settings.amount}~${settings.minOrder}${n > 1 ? `#${n}` : ""}`;
					if (!store.batch(key)) {
						const name = `Quà sinh nhật web ${shortDay(today, true)} – hạn ${shortDay(validTo, true)}${n > 1 ? ` (${n})` : ""}`;
						let made: { id: string; codes: string[] };
						try {
							made = await getIssuer().campaign({
								name,
								count: waiting.length,
								amount: settings.amount,
								minOrder: settings.minOrder,
								startDate: isoDay(today),
								// The website reads a Nhanh end date as that day's midnight, so the last usable day is the one before.
								endDate: isoDay(validTo + 1),
							});
						} catch (e) {
							run.failed.push(`CAMPAIGN ${errText(e)}`);
							break;
						}
						store.saveBatch({
							key,
							batch_id: made.id,
							name,
							count: made.codes.length,
							amount: settings.amount,
							min_order: settings.minOrder,
							valid_from: today,
							valid_to: validTo,
							created_at: now,
						});
						store.addCodes(key, made.codes);
					}
					const left: typeof waiting = [];
					for (const d of waiting) {
						const gift = store.assign({
							phone: d.b.phone,
							year: d.gift.year,
							batchKey: key,
							amount: settings.amount,
							minOrder: settings.minOrder,
							validFrom: d.gift.validFrom,
							validTo: d.gift.validTo,
							now,
						});
						if (!gift) left.push(d);
						else {
							run.given++;
							await getIssuer()
								.markGiven(gift.code)
								.catch((e) =>
									run.failed.push(`GIVEAWAY ${gift.code} ${errText(e)}`),
								);
						}
					}
					waiting = left;
				}
			}
			// Sending: every current gift that has not been tried on a channel yet (a crash between giving and sending
			// is picked up here). A channel that is not configured is recorded as "off".
			for (const g of store.giftsBetween(today, today)) {
				if (g.valid_from > today) continue;
				const b = store.get(g.phone);
				if (!b || b.stopped_at) continue;
				const send = {
					name: b.name,
					phone: g.phone,
					email: b.email,
					code: g.code,
					amount: g.amount,
					minOrder: g.min_order,
					validFrom: g.valid_from,
					validTo: g.valid_to,
					link: `${origin}/?qua=${encodeURIComponent(g.code)}`,
					stopLink: `${origin}/huy-nhan-tin?qua=${encodeURIComponent(b.stop_token)}`,
				};
				for (const channel of ["zalo", "mail"] as const) {
					if (g[channel] !== null) continue;
					const wanted = channel === "zalo" ? b.zalo : b.mail && b.email;
					if (!wanted) continue;
					const sender = senders[channel];
					if (!sender) {
						store.setSent(g.code, channel, "off");
						continue;
					}
					try {
						await sender(send);
						store.setSent(g.code, channel, "sent");
						run.sent[channel]++;
					} catch (e) {
						store.setSent(g.code, channel, `failed:${errText(e)}`);
						run.failed.push(`${channel.toUpperCase()} ${g.code} ${errText(e)}`);
					}
				}
			}
		}
		// Website use → Nhanh "used" (also while gifts are switched off: those codes are still out there).
		for (const g of store.usedNotInNhanh() as GiftRow[]) {
			try {
				await getIssuer().markUsed(g.code);
				store.markNhanhUsed(g.code, now);
			} catch (e) {
				run.failed.push(`USED ${g.code} ${errText(e)}`);
			}
		}
		return run;
	} finally {
		store.unlock("gifts");
	}
}
