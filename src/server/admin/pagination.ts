import { z } from "zod";
import type { Campaign } from "../campaigns/store";
export class AdminQueryError extends Error {}
export function strictQuery(request: Request, allowed: readonly string[]) {
	const params = new URL(request.url).searchParams;
	const values: Record<string, string> = {};
	for (const [key, value] of params) {
		if (!allowed.includes(key) || key in values)
			throw new AdminQueryError("INVALID_INPUT");
		values[key] = value;
	}
	return values;
}
export function listQuery(
	request: Request,
	filter: "status" | "visibility",
	choices: readonly string[],
) {
	const values = strictQuery(request, ["q", filter, "page", "pageSize"]);
	const q = (values.q ?? "").trim();
	const pageRaw = values.page ?? "1";
	const sizeRaw = values.pageSize ?? "20";
	const selected = values[filter] ?? "all";
	if (
		q.length > 120 ||
		!choices.includes(selected) ||
		!/^\d+$/.test(pageRaw) ||
		!Number.isSafeInteger(Number(pageRaw)) ||
		Number(pageRaw) < 1 ||
		!["10", "20", "50"].includes(sizeRaw)
	)
		throw new AdminQueryError("INVALID_INPUT");
	return {
		q: searchText(q),
		selected,
		page: Number(pageRaw),
		pageSize: Number(sizeRaw),
	};
}
export function searchText(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[đĐ]/g, "d")
		.toLowerCase();
}
export function paginate<T>(items: T[], page: number, pageSize: number) {
	const total = items.length;
	const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
	return {
		items: items.slice((current - 1) * pageSize, current * pageSize),
		total,
		page: current,
		pageSize,
	};
}
export function campaignStatus(c: Campaign, now: number) {
	if (c.state !== "enabled") return c.state;
	if (now < Date.parse(c.startsAt)) return "scheduled";
	return now >= Date.parse(c.endsAt) ? "ended" : "active";
}
export function campaignDetailId(request: Request) {
	const input = strictQuery(request, ["id"]);
	const parsed = z.string().uuid().safeParse(input.id);
	if (!parsed.success) throw new AdminQueryError("INVALID_INPUT");
	return parsed.data;
}
