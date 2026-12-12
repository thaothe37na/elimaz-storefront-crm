"use client";
import { humanHeaders } from "../security/human-check";
export class AuthError extends Error {
	constructor(
		public code: string,
		public status: number,
	) {
		super(code);
	}
}
export async function authRequest<T = Record<string, unknown>>(
	path: string,
	body?: unknown,
): Promise<T> {
	let response: Response;
	let human: Record<string, string> = {};
	if (
		body !== undefined &&
		[
			"sign-in/email",
			"sign-up/email",
			"request-password-reset",
			"send-verification-email",
		].includes(path)
	)
		try {
			human = await humanHeaders();
		} catch {
			throw new AuthError("HUMAN_CHECK_FAILED", 0);
		}
	try {
		response = await fetch("/api/auth/" + path, {
			method: body === undefined ? "GET" : "POST",
			headers:
				body === undefined
					? undefined
					: { "Content-Type": "application/json", ...human },
			body: body === undefined ? undefined : JSON.stringify(body),
			credentials: "same-origin",
			cache: "no-store",
		});
	} catch {
		throw new AuthError("NETWORK_ERROR", 0);
	}
	let result: unknown;
	try {
		result = await response.json();
	} catch {
		throw new AuthError("INVALID_RESPONSE", response.status);
	}
	if (!response.ok) {
		const code =
			typeof result === "object" && result && "code" in result
				? String(result.code)
				: "AUTH_ERROR";
		throw new AuthError(code, response.status);
	}
	return result as T;
}
// In-memory only; never store an email/password in a URL or browser storage.
let verificationEmail = "";
export function setVerificationEmail(email: string) {
	verificationEmail = email;
}
export function getVerificationEmail() {
	return verificationEmail;
}
