// Staff alerts in the ELIMAZ Sale Telegram group (bot token + chat id from env). Best effort: never blocks or
// fails the customer's request, and stays silent when not configured (tests, local, staging).
export function telegramSettings(
	env: Record<string, string | undefined> = process.env,
) {
	const token = env.TELEGRAM_BOT_TOKEN?.trim(),
		chatId = env.TELEGRAM_CHAT_ID?.trim();
	return token && chatId ? { token, chatId } : null;
}

export function notifyStaff(
	text: string,
	options: {
		env?: Record<string, string | undefined>;
		fetch?: typeof fetch;
	} = {},
): Promise<boolean> {
	const settings = telegramSettings(options.env);
	if (!settings) return Promise.resolve(false);
	const doFetch = options.fetch ?? fetch;
	return doFetch(`https://api.telegram.org/bot${settings.token}/sendMessage`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			chat_id: settings.chatId,
			text: text.slice(0, 4000),
			disable_web_page_preview: true,
		}),
		signal: AbortSignal.timeout(8000),
	})
		.then((r) => {
			if (!r.ok) console.error("[telegram] sendMessage", r.status);
			return r.ok;
		})
		.catch((e) => {
			console.error("[telegram]", e instanceof Error ? e.name : "ERROR");
			return false;
		});
}

export const vnd = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
