import { readNhanhSettings } from "../nhanh/config";
import type { Coupon } from "../promotions/engine";
import { fixtureIssuer, type Issuer, nhanhIssuer } from "./issuer";
import { runBirthdayGifts } from "./job";
import {
	birthdayIn,
	birthdayInput,
	firstGift,
	type GiftSettings,
	giftMessage,
	maskEmail,
	maskPhone,
	shortDay,
	validDayMonth,
	vnDay,
	ymd,
} from "./rules";
import { createSenders } from "./send";
import { type BirthdayStore, birthdayDataDir, openBirthdays } from "./store";

// One open database per data directory for the life of the process.
const open = new Map<string, BirthdayStore>();
export function birthdays(dataDir: string = birthdayDataDir()) {
	let s = open.get(dataDir);
	if (!s) open.set(dataDir, (s = openBirthdays(dataDir)));
	return s;
}

export class BirthdayError extends Error {
	constructor(
		public code: string,
		public status = 400,
	) {
		super(code);
	}
}
type OrderRecipient = { name: string; mobile: string; email?: string };

/** What the order result page shows: the card, a "saved" line, or nothing. */
export function birthdayView(
	recipient: OrderRecipient | undefined,
	dataDir?: string,
) {
	const store = birthdays(dataDir);
	const settings = store.settings();
	if (!recipient || !settings.enabled) return { state: "off" as const };
	const row = store.get(recipient.mobile);
	const offer = {
		amount: settings.amount,
		daysBefore: settings.daysBefore,
		validDays: settings.validDays,
		minOrder: settings.minOrder,
	};
	if (row?.state === "saved" && row.day && row.month)
		return {
			state: "saved" as const,
			...offer,
			...savedLine(row.day, row.month, row.created_at, settings),
			zalo: !!row.zalo,
			mail: !!row.mail && !!row.email,
		};
	return {
		state: row?.state === "declined" ? ("declined" as const) : ("ask" as const),
		...offer,
		phone: maskPhone(recipient.mobile),
		...(recipient.email ? { email: maskEmail(recipient.email) } : {}),
	};
}
function savedLine(
	day: number,
	month: number,
	createdAt: number,
	settings: GiftSettings,
) {
	const first = firstGift({ day, month, savedDay: vnDay(createdAt) }, settings);
	const thisYear = ymd(vnDay(createdAt)).y;
	return {
		day,
		month,
		// "khoảng ngày 5/3", with the year when the first gift is not this year.
		firstSend: shortDay(first.sendOn, first.year !== thisYear),
		nextYear: first.year !== thisYear,
	};
}

export function saveBirthday(
	recipient: OrderRecipient | undefined,
	orderRef: string,
	input: unknown,
	dataDir?: string,
	now = Date.now(),
) {
	const store = birthdays(dataDir);
	if (!recipient || !store.settings().enabled)
		throw new BirthdayError("BIRTHDAY_OFF", 409);
	const parsed = birthdayInput.safeParse(input);
	if (!parsed.success || !validDayMonth(parsed.data.day, parsed.data.month))
		throw new BirthdayError("INVALID_INPUT");
	const email = recipient.email ?? parsed.data.email ?? null;
	const mail = parsed.data.mail && !!email;
	if (!parsed.data.zalo && !mail) throw new BirthdayError("CHANNEL_REQUIRED");
	store.save({
		phone: recipient.mobile,
		name: recipient.name,
		email: mail ? email : (recipient.email ?? null),
		day: parsed.data.day,
		month: parsed.data.month,
		zalo: parsed.data.zalo,
		mail,
		orderRef,
		now,
	});
	return birthdayView(recipient, dataDir);
}
export function declineBirthday(
	recipient: OrderRecipient | undefined,
	orderRef: string,
	dataDir?: string,
	now = Date.now(),
) {
	if (!recipient) throw new BirthdayError("BIRTHDAY_OFF", 409);
	birthdays(dataDir).decline(recipient.mobile, orderRef, now);
	return birthdayView(recipient, dataDir);
}
export const stopBirthday = (token: string, dataDir?: string) =>
	/^[A-Za-z0-9_-]{20,40}$/.test(token) &&
	birthdays(dataDir).stop(token, Date.now());

/** Phone a gift code belongs to (checkout only accepts it for an order sent to that phone). */
export const giftOwner = (code: string, dataDir?: string) =>
	birthdays(dataDir).giftByCode(code)?.phone;
export const markGiftUsed = (
	code: string,
	orderRef: string,
	dataDir?: string,
) => birthdays(dataDir).markUsed(code, orderRef, Date.now());

/** Fixture voucher source: the codes fixtureIssuer made (local runs and tests only). */
export function fixtureGiftCoupon(
	code: string,
	dataDir?: string,
): Coupon | undefined {
	const store = birthdays(dataDir);
	const raw = store.kv(`fixture-code:${code}`);
	if (!raw) return undefined;
	const c = JSON.parse(raw) as {
		amount: number;
		minOrder: number;
		startDate: string;
		endDate: string;
	};
	return {
		code,
		valueType: 1,
		value: c.amount,
		startsAt: `${c.startDate}T00:00:00+07:00`,
		endsAt: `${c.endDate}T00:00:00+07:00`,
		active: true,
		remainingUses: store.giftByCode(code)?.used_order ? 0 : 1,
		...(c.minOrder ? { minOrder: c.minOrder } : {}),
		productCodes: [],
		notWithSale: false,
	};
}

function issuerFor(store: BirthdayStore): Issuer {
	if ((process.env.COMMERCE_MODE ?? "fixture") === "nhanh") {
		const s = readNhanhSettings();
		if (!s.ok) throw new Error("NHANH_SETTINGS_MISSING");
		return nhanhIssuer(s.settings);
	}
	if (process.env.DEPLOYMENT_STAGE === "live")
		throw new Error("FIXTURE_ON_LIVE");
	return fixtureIssuer(store);
}
const origin = () => process.env.APP_ORIGIN ?? "http://127.0.0.1:4175";
export function runGiftsNow(dataDir?: string, now?: number) {
	const store = birthdays(dataDir);
	return runBirthdayGifts({
		store,
		issuer: () => issuerFor(store),
		senders: createSenders(store),
		origin: origin(),
		now,
	}).then((run) => {
		store.setKv(
			"lastRun",
			JSON.stringify({ at: new Date(now ?? Date.now()).toISOString(), ...run }),
		);
		return run;
	});
}

export type CustomerState =
	| "manual"
	| "due"
	| "waiting"
	| "given"
	| "used"
	| "expired"
	| "stopped";
/**
 * Everyone who left a birthday, with where their gift stands: the latest code while it is current (or 30 days after),
 * otherwise the next sending day. Most urgent first: to message by hand, due today, then by the coming birthday.
 */
function customerList(
	store: BirthdayStore,
	settings: GiftSettings,
	today: number,
) {
	const { y } = ymd(today);
	const order: Record<CustomerState, number> = {
		manual: 0,
		due: 1,
		given: 2,
		waiting: 3,
		used: 4,
		expired: 5,
		stopped: 6,
	};
	return store
		.allSaved()
		.flatMap((b) => {
			if (!b.day || !b.month) return [];
			const { day, month } = b;
			const latest = [y + 1, y, y - 1]
				.map((year) => store.gift(b.phone, year))
				.find(Boolean);
			const current =
				latest && today <= latest.valid_to + 30 ? latest : undefined;
			let state: CustomerState, bday: number, sendOn: number;
			if (current) {
				bday = birthdayIn(current.year, day, month);
				sendOn = current.valid_from;
				const sent = current.zalo === "sent" || current.mail === "sent";
				state = current.used_order
					? "used"
					: current.valid_to < today
						? "expired"
						: !sent && !current.manual_at
							? "manual"
							: "given";
			} else {
				const savedDay = vnDay(b.created_at);
				const year =
					[y, y + 1].find((yr) => {
						const d = birthdayIn(yr, day, month);
						return (
							d >= today &&
							!store.gift(b.phone, yr) &&
							savedDay <= d - settings.minLeadDays
						);
					}) ?? y + 1;
				bday = birthdayIn(year, day, month);
				sendOn = bday - settings.daysBefore;
				state = sendOn <= today ? "due" : "waiting";
			}
			if (b.stopped_at) state = "stopped";
			return [
				{
					name: b.name,
					phone: maskPhone(b.phone),
					fullPhone: b.phone,
					day,
					month,
					birthdayIn: bday - today,
					sendOn: shortDay(sendOn, ymd(sendOn).y !== y),
					sendIn: sendOn - today,
					zalo: !!b.zalo,
					mail: !!b.mail && !!b.email,
					state,
					code: current?.code ?? null,
					usedOrder: current?.used_order ?? null,
					savedAt: new Date(b.created_at).toISOString(),
				},
			];
		})
		.sort(
			(a, b) =>
				order[a.state] - order[b.state] ||
				Math.abs(a.birthdayIn) - Math.abs(b.birthdayIn),
		);
}

/** Admin "Sinh nhật khách": settings, counts and the gifts around a period, with the text to send by hand. */
export function adminBirthdays(
	view: "week" | "month" | "manual",
	dataDir?: string,
	now = Date.now(),
) {
	const store = birthdays(dataDir);
	const settings = store.settings();
	const today = vnDay(now);
	const { y, m } = ymd(today);
	const monthStart = Math.floor(Date.UTC(y, m - 1, 1) / 86400000);
	const monthEnd = Math.floor(Date.UTC(y, m, 1) / 86400000) - 1;
	const [from, to] =
		view === "week"
			? [today, today + 7]
			: view === "month"
				? [monthStart, monthEnd]
				: [today - 60, today + 60];
	const rows = store
		.giftsBetween(from, to)
		.map((g) => {
			const sent = g.zalo === "sent" || g.mail === "sent";
			return {
				name: g.name,
				phone: maskPhone(g.phone),
				fullPhone: g.phone,
				birthday: `${g.day}/${g.month}`,
				code: g.code,
				amount: g.amount,
				validFrom: shortDay(g.valid_from, true),
				validTo: shortDay(g.valid_to, true),
				zalo: g.want_zalo ? (g.zalo ?? "waiting") : null,
				mail: g.want_mail && g.email ? (g.mail ?? "waiting") : null,
				manualAt: g.manual_at ? new Date(g.manual_at).toISOString() : null,
				usedOrder: g.used_order,
				expired: g.valid_to < today,
				needsManual:
					!sent && !g.manual_at && !g.used_order && g.valid_to >= today,
				message: giftMessage({
					name: g.name,
					phone: g.phone,
					code: g.code,
					amount: g.amount,
					validFrom: g.valid_from,
					validTo: g.valid_to,
					minOrder: g.min_order,
					link: `${origin()}/?qua=${encodeURIComponent(g.code)}`,
				}),
			};
		})
		.filter((r) => view !== "manual" || r.needsManual);
	// Birthdays coming up whose gift is not out yet (shown so staff know what the run will do).
	const upcoming = store
		.savedBirthdays()
		.flatMap((b) => {
			if (!b.day || !b.month || view === "manual") return [];
			const savedDay = vnDay(b.created_at);
			for (const year of [y, y + 1]) {
				const bday = birthdayIn(year, b.day, b.month);
				const sendOn = bday - settings.daysBefore;
				if (
					sendOn <= today ||
					savedDay > bday - settings.minLeadDays ||
					store.gift(b.phone, year)
				)
					continue;
				return sendOn <= to
					? [
							{
								name: b.name,
								phone: maskPhone(b.phone),
								birthday: `${b.day}/${b.month}`,
								at: sendOn,
								sendOn: shortDay(sendOn, true),
								zalo: !!b.zalo,
								mail: !!b.mail && !!b.email,
							},
						]
					: [];
			}
			return [];
		})
		.sort((a, b) => a.at - b.at)
		.map(({ at, ...rest }) => rest);
	const yearStart = Math.floor(Date.UTC(y, 0, 1) / 86400000);
	const given = store.givenBetween(
		yearStart,
		Math.floor(Date.UTC(y + 1, 0, 1) / 86400000) - 1,
	);
	const customers = customerList(store, settings, today);
	const soon = customers.filter(
		(c) => c.state === "due" || (c.state === "waiting" && c.sendIn <= 30),
	);
	return {
		settings,
		counts: store.counts(),
		summary: {
			year: y,
			sendSoon: soon.length,
			nextSend:
				soon[0]?.sendOn ??
				customers.find((c) => c.state === "waiting")?.sendOn ??
				null,
			given: given.given,
			givenAmount: given.amount,
			used: given.used,
		},
		customers: customers.map(({ sendIn, ...c }) => c),
		manual: store
			.giftsBetween(today - 60, today + 60)
			.filter(
				(g) =>
					g.zalo !== "sent" &&
					g.mail !== "sent" &&
					!g.manual_at &&
					!g.used_order &&
					g.valid_to >= today,
			)
			.map((g) => ({
				name: g.name,
				phone: maskPhone(g.phone),
				fullPhone: g.phone,
				day: g.day,
				month: g.month,
				birthdayIn: birthdayIn(g.year, g.day, g.month) - today,
				code: g.code,
				amount: g.amount,
				validTo: shortDay(g.valid_to, ymd(g.valid_to).y !== y),
				message: giftMessage({
					name: g.name,
					phone: g.phone,
					code: g.code,
					amount: g.amount,
					validFrom: g.valid_from,
					validTo: g.valid_to,
					minOrder: g.min_order,
					link: `${origin()}/?qua=${encodeURIComponent(g.code)}`,
				}),
			})),
		lastRun: store.kv("lastRun")
			? JSON.parse(store.kv("lastRun") as string)
			: null,
		channels: {
			zalo: !!createSenders(store).zalo,
			mail: !!createSenders(store).mail,
		},
		gifts: rows,
		upcoming,
	};
}
