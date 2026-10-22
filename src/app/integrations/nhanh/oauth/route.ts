import {
	exchangeAccessCode,
	NhanhError,
} from "../../../../server/nhanh/client";
import {
	readNhanhSettings,
	writeStoredToken,
} from "../../../../server/nhanh/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
	"Content-Type": "text/plain; charset=utf-8",
	"Cache-Control": "no-store",
	"Referrer-Policy": "no-referrer",
	"X-Robots-Tag": "noindex, nofollow",
};
const text = (body: string, status: number) =>
	new Response(body, { status, headers });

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
		const returnLink = `${origin}/integrations/nhanh/oauth`;
		return Response.redirect(
			`https://nhanh.vn/oauth?appId=${s.settings.appId}&returnLink=${encodeURIComponent(returnLink)}`,
			302,
		);
	}
	if (code.length > 512) return text("Mã cấp quyền không hợp lệ.", 400);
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
			);
		writeStoredToken(s.settings.dataDir, token);
		return text("Đã kết nối Nhanh. Có thể đóng trang này.", 200);
	} catch (e) {
		console.error(
			"[nhanh-oauth]",
			e instanceof NhanhError ? { code: e.code, detail: e.detail } : String(e),
		);
		return text("Không đổi được mã cấp quyền. Vui lòng cấp quyền lại.", 502);
	}
}
