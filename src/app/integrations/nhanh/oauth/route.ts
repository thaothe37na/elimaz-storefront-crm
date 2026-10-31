import {
	exchangeAccessCode,
	NhanhError,
} from "../../../../server/nhanh/client";
import {
	readNhanhSettings,
	writeStoredToken,
} from "../../../../server/nhanh/config";
import {
	checkOAuthState,
	clearOAuthStateCookie,
	newOAuthState,
} from "../../../../server/nhanh/oauth-state";
import { createNhanhStore } from "../../../../server/nhanh/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
	"Content-Type": "text/plain; charset=utf-8",
	"Cache-Control": "no-store",
	"Referrer-Policy": "no-referrer",
	"X-Robots-Tag": "noindex, nofollow",
};
const text = (body: string, status: number, cookie?: string) =>
	new Response(body, {
		status,
		headers: cookie ? { ...headers, "Set-Cookie": cookie } : headers,
	});

// Owner grants access on nhanh.vn (OAuth step 2); Nhanh redirects back here with ?accessCode=.
// Without accessCode: start the grant. The token is stored server-side only and never shown.
export async function GET(request: Request) {
	const s = readNhanhSettings();
	const origin = process.env.APP_ORIGIN ?? "";
	if (!s.ok || !origin.startsWith("https://"))
		return text("Kết nối Nhanh chưa được cấu hình.", 503);
	const url = new URL(request.url);
	const code = url.searchParams.get("accessCode");
	if (!code) {
		// The state cookie belongs to one host, and Nhanh returns to APP_ORIGIN: a grant started on another of the
		// shop's domains (elimaz.com still proxies /integrations) first moves to APP_ORIGIN, or the cookie would be
		// missing on the way back.
		const host = request.headers.get("host");
		if (host && host !== new URL(origin).host)
			return new Response(null, {
				status: 302,
				headers: { ...headers, Location: `${origin}/integrations/nhanh/oauth` },
			});
		// The state cookie ties the callback to this browser and this start (oauth-state.ts).
		const state = newOAuthState(s.settings.secretKey);
		const returnLink = `${origin}/integrations/nhanh/oauth`;
		return new Response(null, {
			status: 302,
			headers: {
				...headers,
				Location: `https://nhanh.vn/oauth?appId=${s.settings.appId}&returnLink=${encodeURIComponent(returnLink)}`,
				"Set-Cookie": state.cookie,
			},
		});
	}
	if (code.length > 512)
		return text("Mã cấp quyền không hợp lệ.", 400, clearOAuthStateCookie);
	// Only a grant started here, in this browser, in the last 10 minutes, and only once.
	const state = checkOAuthState({
		cookieHeader: request.headers.get("cookie"),
		queryState: url.searchParams.get("state"),
		secret: s.settings.secretKey,
		store: createNhanhStore(s.settings.dataDir),
	});
	if (!state.ok) {
		console.error("[nhanh-oauth]", { code: `STATE_${state.reason}` });
		return text(
			"Phiên cấp quyền đã hết hạn hoặc không hợp lệ. Mở lại /integrations/nhanh/oauth để cấp quyền.",
			400,
			clearOAuthStateCookie,
		);
	}
	try {
		const token = await exchangeAccessCode({
			appId: s.settings.appId,
			secretKey: s.settings.secretKey,
			accessCode: code,
			baseUrl: s.settings.baseUrl,
		});
		// A grant from any other business must not become the website's catalog/order source.
		if (token.businessId !== s.settings.businessId)
			return text(
				"Tài khoản cấp quyền không thuộc doanh nghiệp đã cấu hình.",
				403,
				clearOAuthStateCookie,
			);
		writeStoredToken(s.settings.dataDir, token);
		// A fresh grant reconnects a shop whose earlier token was revoked (appUninstalled): without this the revoked
		// flag outlived the new token and the site stayed disconnected.
		createNhanhStore(s.settings.dataDir).setState("tokenRevoked", "");
		return text(
			"Đã kết nối Nhanh. Có thể đóng trang này.",
			200,
			clearOAuthStateCookie,
		);
	} catch (e) {
		console.error(
			"[nhanh-oauth]",
			e instanceof NhanhError ? { code: e.code, detail: e.detail } : String(e),
		);
		return text(
			"Không đổi được mã cấp quyền. Vui lòng cấp quyền lại.",
			502,
			clearOAuthStateCookie,
		);
	}
}
