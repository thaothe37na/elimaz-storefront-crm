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
it("picks the most used CRM carrier service that Nhanh can quote now", () => {
	const choice = (id: number, serviceCode: string) => ({
		carrier: { sendCarrierType: 2 as const, id, serviceCode, accountId: 1 },
	});
	const usage = [
		{ carrierId: 26, serviceCode: "12490", count: 9 },
		{ carrierId: 29, serviceCode: "DefaultService", count: 5 },
	];
	expect(
		pickByUsage([choice(26, "12491"), choice(29, "DefaultService")], usage),
	).toEqual([choice(29, "DefaultService")]);
	expect(
		pickByUsage([choice(26, "12491"), choice(26, "12490")], usage),
	).toEqual([choice(26, "12490")]);
	expect(pickByUsage([choice(5, "X")], usage)).toEqual([]);
});
