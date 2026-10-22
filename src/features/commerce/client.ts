import type { z } from "zod";
import { PublicApiError, parseCommerceResponse } from "./contracts";
export async function commerceRequest<T>(
	path: string,
	schema: z.ZodType<T>,
	options?: {
		body?: unknown;
		method?: "GET" | "POST" | "DELETE";
		signal?: AbortSignal;
	},
): Promise<T> {
	const response = await fetch(`/commerce/v1/${path}`, {
		method: options ? (options.method ?? "POST") : "GET",
		credentials: "same-origin",
		headers:
			options && options.method !== "GET"
				? { "Content-Type": "application/json" }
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
