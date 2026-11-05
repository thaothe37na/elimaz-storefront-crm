import { expect, it } from "vitest";
import {
	carrierUsage,
	pickByUsage,
	pickCarrier,
} from "../src/server/nhanh/mapping";

const c = (carrierName: string, serviceName: string, customerFee = 30000) => ({
	carrierName,
	serviceName,
	customerFee,
});
const live = [
	c("SPX", "Tiêu chuẩn"),
	c("SPX", "Hàng nặng"),
	c("Best Express", "Tiêu chuẩn"),
	c("Viettel Post", "Giao nhanh NT"),
];
it("offers one choice: the first preferred carrier, standard service, never heavy goods", () => {
	expect(pickCarrier(live, ["Best Express", "SPX", "Viettel Post"])).toEqual([
		c("Best Express", "Tiêu chuẩn"),
	]);
	expect(pickCarrier(live.slice(0, 2), ["Best Express", "SPX"])).toEqual([
		c("SPX", "Tiêu chuẩn"),
	]);
});
it("falls back to the cheapest usable service when no preferred carrier is offered", () => {
	expect(
		pickCarrier(
			[c("GHN", "Chuẩn", 32000), c("GHTK", "Bộ", 28000)],
			["Best Express"],
		),
	).toEqual([c("GHTK", "Bộ", 28000)]);
	expect(pickCarrier([], ["Best Express"])).toEqual([]);
});
it("counts shop-account carrier services used on CRM orders, most used first", () => {
	const o = (id: number, code: string | null, type = 2) => ({
		carrier: { id, sendCarrierType: type, service: { id: 0, code } },
	});
	expect(
		carrierUsage([
			o(26, "12490"),
			o(29, "DefaultService"),
			o(26, "12490"),
			o(12, null, 1),
			o(2, null),
			{ broken: true },
		]),
	).toEqual([
		{ carrierId: 26, serviceCode: "12490", count: 2 },
		{ carrierId: 29, serviceCode: "DefaultService", count: 1 },
	]);
});
it("offers each carrier the CRM uses, with its most used service, most used carrier first", () => {
	const choice = (id: number, serviceCode: string) => ({
		carrier: { sendCarrierType: 2 as const, id, serviceCode, accountId: 1 },
	});
	// As on the live CRM 05/11: Best Express 448, SPX 421, Viettel 93 orders.
	const usage = [
		{ carrierId: 26, serviceCode: "12490", count: 448 },
		{ carrierId: 29, serviceCode: "DefaultService", count: 421 },
		{ carrierId: 26, serviceCode: "12491", count: 7 },
		{ carrierId: 2, serviceCode: "ECOD", count: 93 },
	];
	// All three carriers, in the CRM's order; Best's less used service is not offered twice.
	expect(
		pickByUsage(
			[
				choice(2, "ECOD"),
				choice(26, "12491"),
				choice(29, "DefaultService"),
				choice(26, "12490"),
			],
			usage,
		),
	).toEqual([choice(26, "12490"), choice(29, "DefaultService"), choice(2, "ECOD")]);
	// A carrier Nhanh cannot quote right now is simply left out; its next used service is the fallback.
	expect(
		pickByUsage([choice(26, "12491"), choice(29, "DefaultService")], usage),
	).toEqual([choice(29, "DefaultService"), choice(26, "12491")]);
	// Services and carriers the CRM never uses are never offered.
	expect(pickByUsage([choice(5, "X"), choice(29, "Express")], usage)).toEqual([]);
	// Shop-price-list rows (type 1) never match the shop's own accounts.
	expect(
		pickByUsage(
			[{ carrier: { sendCarrierType: 1 as const, id: 26, serviceId: 12490 } }],
			usage,
		),
	).toEqual([]);
});
