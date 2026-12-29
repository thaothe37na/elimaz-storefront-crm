import { z } from "zod";

/**
 * Birthday gift (owner 01/11/2026). After an order the shopper leaves a day and month; a few days before that birthday
 * the shopper gets a one-use code (crm mode: made by the CRM; fixture: made here) by Zalo and/or email. Dates
 * are Vietnam calendar days (UTC+7, no daylight saving), counted as whole days since 1970-01-01.
 */
export const giftSettingsSchema = z.strictObject({
	enabled: z.boolean(),
	/** Money off, VND. */
	amount: z.number().int().min(10000).max(1000000),
	/** The code is sent this many days before the birthday. */
	daysBefore: z.number().int().min(0).max(30),
	/** Days the code can be used, from the day it is sent. */
	validDays: z.number().int().min(1).max(60),
	/** A birthday saved fewer days than this before it gets its first gift the next year (no "birthday next week"). */
	minLeadDays: z.number().int().min(0).max(120),
	/** Smallest order (merchandise after sale prices) the code applies to; 0 = any. */
	minOrder: z.number().int().min(0).max(100000000),
});
export type GiftSettings = z.infer<typeof giftSettingsSchema>;
export const DEFAULT_GIFT_SETTINGS: GiftSettings = {
	enabled: true,
	amount: 50000,
	daysBefore: 7,
	validDays: 14,
	minLeadDays: 30,
	minOrder: 0,
};

export const birthdayInput = z.strictObject({
	day: z.number().int().min(1).max(31),
	month: z.number().int().min(1).max(12),
	zalo: z.boolean(),
	mail: z.boolean(),
	/** Only when the order had none. */
	email: z.email().max(200).optional(),
});
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const validDayMonth = (day: number, month: number) =>
	month >= 1 && month <= 12 && day >= 1 && day <= MONTH_DAYS[month - 1];

const DAY = 86400000;
const VN = 7 * 3600000;
/** Vietnam calendar day of a timestamp. */
export const vnDay = (ms: number) => Math.floor((ms + VN) / DAY);
export const dayOf = (y: number, m: number, d: number) =>
	Math.floor(Date.UTC(y, m - 1, d) / DAY);
export function ymd(day: number) {
	const d = new Date(day * DAY);
	return {
		y: d.getUTCFullYear(),
		m: d.getUTCMonth() + 1,
		d: d.getUTCDate(),
	};
}
/** 2027-03-05 (Y-m-d). */
export const isoDay = (day: number) =>
	new Date(day * DAY).toISOString().slice(0, 10);
/** 5/3 or 5/3/2027 for shoppers and staff. */
export function shortDay(day: number, withYear = false) {
	const { y, m, d } = ymd(day);
	return withYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** 29/2 is celebrated on 28/2 in other years. */
export const birthdayIn = (year: number, day: number, month: number) =>
	dayOf(year, month, month === 2 && day === 29 && !leap(year) ? 28 : day);

/** The birthday year whose gift is due today, with its window; undefined when nothing is due. */
export function dueGift(
	b: { day: number; month: number; savedDay: number },
	today: number,
	s: GiftSettings,
) {
	const year = ymd(today).y;
	for (const y of [year, year + 1]) {
		const birthday = birthdayIn(y, b.day, b.month);
		const sendOn = birthday - s.daysBefore;
		if (today < sendOn || today > birthday) continue;
		if (b.savedDay > birthday - s.minLeadDays) continue;
		return {
			year: y,
			birthday,
			validFrom: today,
			validTo: sendOn + s.validDays - 1,
		};
	}
	return undefined;
}
/**
 * When the first gift goes out for a birthday saved on savedDay: its usual sending day, or the day of saving when that
 * has passed (minLeadDays shorter than daysBefore; the CRM then gives it at once, dueGiftAt).
 */
export function firstGift(
	b: { day: number; month: number; savedDay: number },
	s: GiftSettings,
) {
	let y = ymd(b.savedDay).y;
	while (birthdayIn(y, b.day, b.month) - s.minLeadDays < b.savedDay) y++;
	const birthday = birthdayIn(y, b.day, b.month);
	return {
		year: y,
		birthday,
		sendOn: Math.max(birthday - s.daysBefore, b.savedDay),
	};
}

export const maskPhone = (p: string) => `${p.slice(0, 4)} ••• ${p.slice(-3)}`;
export function maskEmail(e: string) {
	const [local, domain] = e.split("@");
	return `${local.slice(0, Math.min(3, Math.max(1, local.length - 1)))}•••@${domain}`;
}
export const money = (v: number) => `${v.toLocaleString("vi-VN")} ₫`;
/** The first name a Vietnamese shopper is called by (last word of the full name). */
export const callName = (name: string) => name.trim().split(/\s+/).pop() ?? "";

/** One text for Zalo, email and staff who send it by hand. */
export function giftMessage(g: {
	name: string;
	phone: string;
	code: string;
	amount: number;
	validFrom: number;
	validTo: number;
	minOrder: number;
	link: string;
}) {
	const who = callName(g.name);
	return [
		`Mừng sinh nhật${who ? ` ${who}` : ""}! ELIMAZ tặng bạn mã ${g.code} giảm ${money(g.amount)}${g.minOrder ? ` cho đơn từ ${money(g.minOrder)}` : ""}.`,
		`Dùng từ ${shortDay(g.validFrom)} đến ${shortDay(g.validTo)}, cho đơn giao tới số ${maskPhone(g.phone)}.`,
		`Mua sắm với quà sinh nhật: ${g.link}`,
	].join("\n");
}
