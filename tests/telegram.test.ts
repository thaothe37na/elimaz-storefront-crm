import { expect, it } from "vitest";
import { notifyStaff, telegramSettings } from "../src/server/notify/telegram";

it("stays silent until both the bot token and the chat id are configured", async () => {
	expect(telegramSettings({ TELEGRAM_BOT_TOKEN: "x" })).toBeNull();
	let called = false;
	const fake = (async () => {
		called = true;
		return new Response("{}");
	}) as typeof fetch;
	expect(await notifyStaff("hi", { env: {}, fetch: fake })).toBe(false);
	expect(called).toBe(false);
});
it("posts plain text to the Sale group and never throws when Telegram fails", async () => {
	const calls: { url: string; body: Record<string, unknown> }[] = [];
	const env = { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_CHAT_ID: "-100200" };
	const ok = (async (url: string, init: RequestInit) => {
		calls.push({ url, body: JSON.parse(String(init.body)) });
		return new Response("{}");
	}) as typeof fetch;
	expect(await notifyStaff("🛍 Đơn web mới", { env, fetch: ok })).toBe(true);
	expect(calls[0]).toEqual({
		url: "https://api.telegram.org/bot123:abc/sendMessage",
		body: {
			chat_id: "-100200",
			text: "🛍 Đơn web mới",
			disable_web_page_preview: true,
		},
	});
	const down = (async () => {
		throw new Error("network");
	}) as typeof fetch;
	expect(await notifyStaff("x", { env, fetch: down })).toBe(false);
});
