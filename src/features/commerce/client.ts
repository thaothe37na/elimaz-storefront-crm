import type { z } from "zod";
import { HumanCheckError, humanHeaders } from "../security/human-check";
import { PublicApiError, parseCommerceResponse } from "./contracts";

/** Requests the server only accepts with a "Tôi là con người" token (see server/commerce/http.ts). */
const humanChecked = (path: string) =>
	/^(checkouts|order-lookups|contact-requests|service-requests)$|^orders\/[^/]+\/service-requests$/.test(
		path.split("?")[0],
	);
export async function commerceRequest<T>(
	path: string,
	schema: z.ZodType<T>,
	options?: {
		body?: unknown;
		method?: "GET" | "POST" | "DELETE";
		signal?: AbortSignal;
	},
): Promise<T> {
	const method = options ? (options.method ?? "POST") : "GET";
	let human: Record<string, string> = {};
	if (method === "POST" && humanChecked(path))
		try {
			human = await humanHeaders();
		} catch (e) {
			throw new PublicApiError(
				e instanceof HumanCheckError ? e.message : "HUMAN_CHECK_FAILED",
			);
		}
	const response = await fetch(`/commerce/v1/${path}`, {
		method,
		credentials: "same-origin",
		headers:
			options && options.method !== "GET"
				? { "Content-Type": "application/json", ...human }
				: undefined,
		body:
			options && options.method !== "GET"
				? JSON.stringify(options.body)
				: undefined,
		signal: options?.signal,
		cache: "no-store",
	});
	let json: unknown;
	try {
		json = await response.json();
	} catch {
		throw new PublicApiError("INVALID_RESPONSE");
	}
	return parseCommerceResponse(json, schema);
}
