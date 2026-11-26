import { stripAccents } from "../../features/text";
import {
	giftHint,
	pushBirthdays,
	queueRegistration,
	sendCrmGifts,
	stopWithCrm,
} from "../crm/birthdays";
import {
	type CrmBirthdaySettings,
	createCrmBirthdaySettings,
} from "../crm/birthday-settings";
import { type CrmClient, createCrmClient } from "../crm/client";
import { commerceMode, crmSettings } from "../crm/settings";
import { readNhanhSettings } from "../nhanh/config";
import type { Coupon } from "../promotions/engine";
import { deliveredPhones } from "./delivered";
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

/** COMMERCE_SOURCE=crm: the CRM client for birthdays (Task 213); null in every other mode or when unset. */
function crmBirthdayClient(): CrmClient | null {
	if (commerceMode() !== "crm") return null;
	const s = crmSettings();
	return s.crm
		? createCrmClient({ baseUrl: s.crm.apiUrl, serviceKey: s.crm.serviceKey })
		: null;
}

// One CRM settings reader for the process (its copy is what a CRM outage falls back on); a new one if the CRM changes.
let crmGift: { key: string; reader: CrmBirthdaySettings } | null = null;
/**
 * The gift settings the card and the form go by. crm mode (Task 213d): the CRM's (webBirthdaySettings), the website's
 * own are not used; null (card hidden) while the CRM has never answered or crm mode lacks its settings. Other modes:
 * the website's saved settings, as before.
 */
async function giftSettings(
	store: BirthdayStore,
): Promise<GiftSettings | null> {
	if (commerceMode() !== "crm") return store.settings();
	const s = crmSettings();
	if (!s.crm) return null;
	const key = `${s.crm.apiUrl}\n${s.crm.serviceKey}`;
	if (crmGift?.key !== key)
		crmGift = {
			key,
			reader: createCrmBirthdaySettings({
				client: createCrmClient({
					baseUrl: s.crm.apiUrl,
					serviceKey: s.crm.serviceKey,
				}),
			}),
		};
	return crmGift.reader.get();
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
export async function birthdayView(
	recipient: OrderRecipient | undefined,
	dataDir?: string,
) {
	const store = birthdays(dataDir);
	const settings = await giftSettings(store);
	if (!recipient || !settings?.enabled) return { state: "off" as const };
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

export async function saveBirthday(
	recipient: OrderRecipient | undefined,
	orderRef: string,
	input: unknown,
	dataDir?: string,
	now = Date.now(),
) {
	const store = birthdays(dataDir);
	if (!recipient || !(await giftSettings(store))?.enabled)
		throw new BirthdayError("BIRTHDAY_OFF", 409);
	const parsed = birthdayInput.safeParse(input);
	if (!parsed.success || !validDayMonth(parsed.data.day, parsed.data.month))
		throw new BirthdayError("INVALID_INPUT");
	const email = recipient.email ?? parsed.data.email ?? null;
	const mail = parsed.data.mail && !!email;
	if (!parsed.data.zalo && !mail) throw new BirthdayError("CHANNEL_REQUIRED");
	const saved = store.save({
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
	// crm mode: a new birthday goes to the CRM (queued; sent now and again on each gift run until answered). One saved
	// before the switch is moved by the data import (Task 466/467), not here (its first-gift wait would restart).
	if (saved.created && commerceMode() === "crm") {
		queueRegistration(store, {
			phone: recipient.mobile,
			name: recipient.name,
			day: parsed.data.day,
			month: parsed.data.month,
			zalo: parsed.data.zalo,
			mail,
			email: mail ? email : null,
		});
		const client = crmBirthdayClient();
		if (client) void pushBirthdays(client, store).catch(() => undefined);
	}
	return birthdayView(recipient, dataDir);
}
export async function declineBirthday(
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

/** The stop link: the CRM's stop code in crm mode (Task 213), else the website's own. */
export async function stopBirthdayAny(token: string, dataDir?: string) {
	const client = crmBirthdayClient();
	return client
		? stopWithCrm(client, birthdays(dataDir), token, Date.now())
		: stopBirthday(token, dataDir);
}
/** crm mode: amount and minimum order of a birthday code this website sent (voucher box before the phone is known). */
export const crmGiftHint = (code: string, dataDir?: string, now = Date.now()) =>
	giftHint(birthdays(dataDir), code, now);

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
	const client = crmBirthdayClient();
	// crm mode: the CRM picks customers and makes codes; the website only sends them (never Nhanh, never its own).
	// Settings missing in crm mode: nothing is given (fail closed), the run says why.
	const run = client
		? runCrmGifts(client, store, now ?? Date.now())
		: commerceMode() === "crm"
			? Promise.resolve({
					due: 0,
					given: 0,
					sent: { zalo: 0, mail: 0 },
					failed: ["CRM_SETTINGS_MISSING"],
				})
			: runBirthdayGifts({
					store,
					issuer: () => issuerFor(store),
					senders: createSenders(store),
					origin: origin(),
					delivered: (phones) =>
						deliveredPhones(phones, dataDir ?? birthdayDataDir()),
					now,
				});
	return run.then((run) => {
		store.setKv(
			"lastRun",
			JSON.stringify({ at: new Date(now ?? Date.now()).toISOString(), ...run }),
		);
		return run;
	});
}

async function runCrmGifts(
	client: CrmClient,
	store: BirthdayStore,
	now: number,
): Promise<Awaited<ReturnType<typeof runBirthdayGifts>>> {
	if (!store.lock("gifts", now, 10 * 60000))
		return {
			due: 0,
			given: 0,
			sent: { zalo: 0, mail: 0 },
			failed: ["ANOTHER_RUN_IN_PROGRESS"],
		};
	try {
		return await sendCrmGifts({
			client,
			store,
			senders: createSenders(store),
			origin: origin(),
			now,
		});
	} finally {
		store.unlock("gifts");
	}
}

export type CustomerState =
	| "manual"
	| "due"
	| "unconfirmed"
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
	dataDir: string = birthdayDataDir(),
) {
	const saved = store.allSaved();
	// The gift waits for a delivered website order (deliveredPhones): shown as its own state, not "due".
	const delivered = deliveredPhones(
		saved.map((b) => b.phone),
		dataDir,
	);
	const { y } = ymd(today);
	const order: Record<CustomerState, number> = {
		manual: 0,
		due: 1,
		unconfirmed: 2,
		given: 3,
		waiting: 4,
		used: 5,
		expired: 6,
		stopped: 7,
	};
	const gifts = new Map(
		store.allGifts().map((g) => [`${g.phone}~${g.year}`, g] as const),
	);
	const giftOf = (phone: string, year: number) => gifts.get(`${phone}~${year}`);
	return saved
		.flatMap((b) => {
			if (!b.day || !b.month) return [];
			const { day, month } = b;
			const latest = [y + 1, y, y - 1]
				.map((year) => giftOf(b.phone, year))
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
							!giftOf(b.phone, yr) &&
							savedDay <= d - settings.minLeadDays
						);
					}) ?? y + 1;
				bday = birthdayIn(year, day, month);
				sendOn = bday - settings.daysBefore;
				state =
					sendOn > today
						? "waiting"
						: delivered.has(b.phone)
							? "due"
							: "unconfirmed";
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

type Page = { page: number; pageSize: number };
function pageOf<T>(items: T[], { page, pageSize }: Page) {
	const total = items.length;
	const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
	return {
		rows: items.slice((current - 1) * pageSize, current * pageSize),
		total,
		page: current,
		pageSize,
	};
}
const matches = (q: string, name: string, phone: string) => {
	const text = stripAccents(q.trim()),
		digits = q.replace(/\D/g, "");
	return (
		!text ||
		stripAccents(name).includes(text) ||
		(digits.length >= 3 && phone.includes(digits))
	);
};

/**
 * Admin "Sinh nhật khách" (tabs, owner 02/11/2026): the head of the screen. The lists come page by page from
 * adminTodo and adminCustomers, so the screen stays the same size with 10 or 10 000 customers.
 */
export function adminOverview(dataDir?: string, now = Date.now()) {
	const store = birthdays(dataDir);
	const settings = store.settings();
	const today = vnDay(now);
	const { y } = ymd(today);
	const customers = customerList(store, settings, today, dataDir);
	const given = store.givenBetween(
		Math.floor(Date.UTC(y, 0, 1) / 86400000),
		Math.floor(Date.UTC(y + 1, 0, 1) / 86400000) - 1,
	);
	return {
		settings,
		summary: {
			year: y,
			saved: customers.length,
			declined: store.counts().declined ?? 0,
			todo: store.pendingManual(today).length,
			sendSoon: customers.filter(
				(c) =>
					c.state === "due" ||
					(c.state === "waiting" && c.sendIn >= 0 && c.sendIn <= 7),
			).length,
			given: given.given,
			used: given.used,
		},
		lastRun: store.kv("lastRun")
			? JSON.parse(store.kv("lastRun") as string)
			: null,
		channels: {
			zalo: !!createSenders(store).zalo,
			mail: !!createSenders(store).mail,
		},
	};
}

export type TodoQuery = Page & {
	q: string;
	sort: "birthday" | "expiry" | "newest";
};
/** Gifts staff still have to message by hand, with the message and the full phone to send it. */
export function adminTodo(
	query: TodoQuery,
	dataDir?: string,
	now = Date.now(),
) {
	const store = birthdays(dataDir);
	const today = vnDay(now);
	const { y } = ymd(today);
	const rows = store
		.pendingManual(today)
		.filter((g) => matches(query.q, g.name, g.phone))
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
			expiresIn: g.valid_to - today,
			createdAt: g.created_at,
			zalo: !!g.want_zalo,
			mail: !!g.want_mail && !!g.email,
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
		}))
		.sort((a, b) =>
			query.sort === "expiry"
				? a.expiresIn - b.expiresIn
				: query.sort === "newest"
					? b.createdAt - a.createdAt
					: a.birthdayIn - b.birthdayIn,
		)
		.map(({ createdAt, expiresIn, ...r }) => r);
	return pageOf(rows, query);
}

export const CUSTOMER_STATES = [
	"manual",
	"due",
	"unconfirmed",
	"waiting",
	"given",
	"used",
	"expired",
	"stopped",
] as const satisfies readonly CustomerState[];
export type CustomersQuery = Page & {
	q: string;
	state: CustomerState | "all";
	month: number;
	/** Every matching row (download), not one page. */
	all?: boolean;
};
/** Everyone who left a birthday, filtered and paged on the server, with the counts the filters show. */
export function adminCustomers(
	query: CustomersQuery,
	dataDir?: string,
	now = Date.now(),
) {
	const store = birthdays(dataDir);
	const list = customerList(
		store,
		store.settings(),
		vnDay(now),
		dataDir,
	).filter((c) => matches(query.q, c.name, c.fullPhone));
	// Each filter's count is taken with the other filters applied, so the numbers match what a click shows.
	const inMonth = list.filter((c) => !query.month || c.month === query.month);
	const inState = list.filter(
		(c) => query.state === "all" || c.state === query.state,
	);
	const states = Object.fromEntries(
		CUSTOMER_STATES.map((st) => [
			st,
			inMonth.filter((c) => c.state === st).length,
		]),
	) as Record<CustomerState, number>;
	const months = Array.from(
		{ length: 12 },
		(_, i) => inState.filter((c) => c.month === i + 1).length,
	);
	const shown = inMonth
		.filter((c) => query.state === "all" || c.state === query.state)
		.map(({ sendIn, ...c }) => c);
	if (query.all)
		return {
			rows: shown,
			total: shown.length,
			page: 1,
			pageSize: shown.length,
			states,
			months,
		};
	return { ...pageOf(shown, query), states, months };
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
	const customers = customerList(store, settings, today, dataDir);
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
