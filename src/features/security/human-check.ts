"use client";
/**
 * Browser side of the "Tôi là con người" check (Cloudflare Turnstile). Most visitors never see anything: Turnstile
 * decides in the background. Only when it wants an interaction does a small card appear with its checkbox. Each
 * protected request gets a fresh single-use token in the x-captcha-response header. With no site key on the page
 * (local, e2e) it adds nothing.
 */
type Turnstile = {
	render(element: HTMLElement, options: Record<string, unknown>): string;
	remove(widgetId: string): void;
};
declare global {
	interface Window {
		turnstile?: Turnstile;
	}
}

export class HumanCheckError extends Error {}

/**
 * Codes meaning the check did not pass: cancelled, timed out, the widget could not load, or the server (our own
 * or better-auth's captcha plugin) refused the token. Nothing was sent or created, so forms say so instead of a
 * generic "not found" / "could not connect".
 */
export const isHumanCheckCode = (code: string) =>
	code.startsWith("HUMAN_CHECK") ||
	["TURNSTILE_UNAVAILABLE", "VERIFICATION_FAILED", "MISSING_RESPONSE"].includes(
		code,
	);
export const HUMAN_CHECK_MESSAGE =
	"Chưa xác minh được bạn là người thật nên yêu cầu chưa được gửi. Vui lòng thử lại.";

let script: Promise<Turnstile> | null = null;
function loadTurnstile() {
	script ??= new Promise<Turnstile>((resolve, reject) => {
		const tag = document.createElement("script");
		tag.src =
			"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
		tag.async = true;
		tag.onload = () =>
			window.turnstile
				? resolve(window.turnstile)
				: reject(new HumanCheckError("TURNSTILE_UNAVAILABLE"));
		tag.onerror = () => {
			script = null;
			reject(new HumanCheckError("TURNSTILE_UNAVAILABLE"));
		};
		document.head.appendChild(tag);
	});
	return script;
}

/**
 * One widget per request, mounted inside the open modal when there is one (a modal makes everything outside it
 * inert, so a card on <body> could not be clicked), removed again once it answered.
 */
async function token(siteKey: string, silent = false) {
	const turnstile = await loadTurnstile();
	const host =
		document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]') ??
		document.body;
	const card = document.createElement("div");
	card.className = "human-check";
	card.hidden = true;
	card.setAttribute("role", "dialog");
	card.setAttribute("aria-modal", "true");
	card.setAttribute("aria-labelledby", "human-check-title");
	card.innerHTML =
		'<div class="human-check-card"><p class="human-check-title" id="human-check-title">Xác minh bạn là người thật</p>' +
		'<p class="human-check-lead">Bấm vào ô bên dưới để ELIMAZ tiếp tục gửi yêu cầu của bạn.</p>' +
		'<div class="human-check-widget"></div><button type="button" class="text-link">Hủy</button></div>';
	host.appendChild(card);
	return new Promise<string>((resolve, reject) => {
		let id = "";
		let done = false;
		const finish = (result: { token: string } | { error: string }) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			try {
				if (id) turnstile.remove(id);
			} catch {
				/* already gone */
			}
			card.remove();
			if ("token" in result) resolve(result.token);
			else reject(new HumanCheckError(result.error));
		};
		const timer = setTimeout(
			() => finish({ error: "HUMAN_CHECK_TIMEOUT" }),
			120_000,
		);
		card
			.querySelector("button")
			?.addEventListener("click", () =>
				finish({ error: "HUMAN_CHECK_CANCELLED" }),
			);
		try {
			id = turnstile.render(
				card.querySelector(".human-check-widget") as HTMLElement,
				{
					sitekey: siteKey,
					appearance: "interaction-only",
					language: "vi",
					callback: (t: string) => finish({ token: t }),
					"error-callback": () => finish({ error: "HUMAN_CHECK_FAILED" }),
					"expired-callback": () => finish({ error: "HUMAN_CHECK_EXPIRED" }),
					"before-interactive-callback": () => {
						// A token fetched ahead of time never interrupts the shopper: if Cloudflare wants a click,
						// give up here and let the real request show the card when they press the button.
						if (silent) finish({ error: "HUMAN_CHECK_NEEDS_CLICK" });
						else card.hidden = false;
					},
					"after-interactive-callback": () => {
						card.hidden = true;
					},
				},
			);
		} catch {
			finish({ error: "TURNSTILE_UNAVAILABLE" });
		}
	});
}

/**
 * A token fetched ahead of time (owner 05/11: "đặt hàng chờ hơi lâu" — the check took ~2.4 s after pressing
 * "Đặt hàng"). Turnstile tokens are single use and valid for 300 s, so one is kept for at most FRESH_MS and handed to
 * the next protected request only once.
 */
const FRESH_MS = 240_000;
let ready: { at: number; value: Promise<string | null> } | null = null;
let refresh: ReturnType<typeof setTimeout> | undefined;
let refreshes = 0;

/**
 * Starts the check in the background while the shopper fills a form (checkout), so pressing the button sends at
 * once. Silent: it never shows the card. Keeps a fresh token for up to ~30 minutes on an open page.
 */
export function prepareHumanCheck() {
	const siteKey = document.documentElement.dataset.turnstile;
	if (!siteKey) return;
	if (ready && Date.now() - ready.at < FRESH_MS) return;
	ready = {
		at: Date.now(),
		value: token(siteKey, true).catch(() => null),
	};
	clearTimeout(refresh);
	if (refreshes++ < 7)
		refresh = setTimeout(() => {
			ready = null;
			prepareHumanCheck();
		}, FRESH_MS);
}

/** Headers for a protected request: empty when the check is off, otherwise a prepared or fresh token. */
export async function humanHeaders(): Promise<Record<string, string>> {
	const siteKey = document.documentElement.dataset.turnstile;
	if (!siteKey) return {};
	const prepared = ready && Date.now() - ready.at < FRESH_MS ? ready : null;
	ready = null; // single use, whatever happens next
	const early = prepared ? await prepared.value : null;
	if (early) {
		refreshes = 0;
		return { "x-captcha-response": early };
	}
	return { "x-captcha-response": await token(siteKey) };
}
