import { getCustomerAuth } from "./config";
export async function getVerifiedCustomer(headers: Headers) {
	// Guests carry no session cookie (cookiePrefix "elimaz", "__Secure-" over https): don't build the
	// auth stack for them, so guest checkout keeps working even if account mail is misconfigured.
	if (
		!/(?:^|;\s*)(?:__Secure-)?elimaz\.session_token=/.test(
			headers.get("cookie") ?? "",
		)
	)
		return null;
	const { auth } = await getCustomerAuth();
	const session = await auth.api.getSession({ headers });
	return session?.user.emailVerified ? session.user : null;
}
export { safeReturnPath } from "../../features/account/paths";
