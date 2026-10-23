"use client";
/**
 * Browser side of the "Tôi là con người" check (Cloudflare Turnstile). Most visitors never see anything: Turnstile
 * decides in the background. Only when it wants an interaction does a small card appear with its checkbox. Each
 * protected request gets a fresh single-use token in the x-captcha-response header. With no site key on the page
 * (local, e2e) it adds nothing.
 */
type Turnstile = {
	render(element: HTMLElement, options: Record<string, unknown>): string;
	execute(widgetId: string): void;
	reset(widgetId: string): void;
};
declare global {
	interface Window {
		turnstile?: Turnstile;
	}
}

export class HumanCheckError extends Error {}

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

type Waiter = { resolve: (token: string) => void; reject: (e: Error) => void };
let widget: { id: string; card: HTMLElement; turnstile: Turnstile } | null =
	null;
let waiter: Waiter | null = null;
let queue: Promise<unknown> = Promise.resolve();

function settle(result: { token: string } | { error: string }) {
	const current = waiter;
	waiter = null;
	if (widget) widget.card.hidden = true;
	if (!current) return;
	if ("token" in result) current.resolve(result.token);
	else current.reject(new HumanCheckError(result.error));
}

async function ensureWidget(siteKey: string) {
	if (widget) return widget;
	const turnstile = await loadTurnstile();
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
	document.body.appendChild(card);
	card
		.querySelector("button")
		?.addEventListener("click", () =>
			settle({ error: "HUMAN_CHECK_CANCELLED" }),
		);
	const id = turnstile.render(
		card.querySelector(".human-check-widget") as HTMLElement,
		{
			sitekey: siteKey,
			execution: "execute",
			appearance: "interaction-only",
			language: "vi",
			callback: (token: string) => settle({ token }),
			"error-callback": () => settle({ error: "HUMAN_CHECK_FAILED" }),
			"expired-callback": () => settle({ error: "HUMAN_CHECK_EXPIRED" }),
			"before-interactive-callback": () => {
				card.hidden = false;
			},
			"after-interactive-callback": () => {
				card.hidden = true;
			},
		},
	);
	widget = { id, card, turnstile };
	return widget;
}

function token(siteKey: string) {
	// One check at a time: the single widget hands out one token per request.
	const run = queue.then(async () => {
		const w = await ensureWidget(siteKey);
		return new Promise<string>((resolve, reject) => {
			const timer = setTimeout(
				() => settle({ error: "HUMAN_CHECK_TIMEOUT" }),
				120_000,
			);
			waiter = {
				resolve: (t) => {
					clearTimeout(timer);
					resolve(t);
				},
				reject: (e) => {
					clearTimeout(timer);
					reject(e);
				},
			};
			w.turnstile.reset(w.id);
			w.turnstile.execute(w.id);
		});
	});
	queue = run.catch(() => undefined);
	return run;
}

/** Headers for a protected request: empty when the check is off, otherwise a fresh token. */
export async function humanHeaders(): Promise<Record<string, string>> {
	const siteKey = document.documentElement.dataset.turnstile;
	if (!siteKey) return {};
	return { "x-captcha-response": await token(siteKey) };
}
