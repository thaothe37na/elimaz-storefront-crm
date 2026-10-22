// READ-ONLY check against Nhanh (product/list, promotion/pricelist, promotion/batch only). Usage: node scripts/nhanh-readonly-verify.mjs "$PWD" while the nhanh dev server runs on 4175.
import { readFileSync } from "node:fs";
const dir = process.argv[2];
const token = JSON.parse(readFileSync(dir + "/.nhanh-live-data/nhanh-token.json", "utf8"));
const APP = 78607, BIZ = 220244, DEPOT = 228219;
const ALLOWED = new Set(["product/list", "promotion/pricelist", "promotion/batch"]);
async function nhanh(path, body) {
	if (!ALLOWED.has(path)) throw new Error("not allowed: " + path);
	const r = await fetch(`https://pos.open.nhanh.vn/v3.0/${path}?appId=${APP}&businessId=${BIZ}`, {
		method: "POST",
		headers: { Authorization: token.accessToken, "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	return r.json();
}
const web = await fetch("http://127.0.0.1:4175/commerce/v1/catalog?size=100").then((r) => r.json());
const model = web.data.items.find((p) => {
	const colors = new Set(p.variants.map((v) => v.color));
	const sizes = new Set(p.variants.map((v) => v.size));
	return colors.size >= 2 && sizes.size >= 2;
});
const colors = [...new Set(model.variants.map((v) => v.color))].slice(0, 2);
const sizes = [...new Set(model.variants.map((v) => v.size))].slice(0, 2);
const picked = model.variants.filter((v) => colors.includes(v.color) && sizes.includes(v.size));
const ids = picked.map((v) => Number(v.id.slice("nhanh-".length)));
const src = await nhanh("product/list", { filters: { ids }, paginator: { size: 100 } });
const rows = picked.map((v) => {
	const p = (src.data ?? []).find((x) => x.id === Number(v.id.slice(6)));
	const depot = p?.inventory?.depots?.find((d) => d.id === DEPOT);
	const mode = p?.priceVatMode ?? 2;
	const price = p ? Math.round(mode === 1 ? p.prices.retail : p.prices.retail + (p.prices.retailVat ?? 0)) : null;
	const stock = depot ? Math.max(0, Math.floor(depot.available)) : null;
	return {
		id: v.id, code: p?.code, color: v.color, size: v.size,
		webPrice: v.unitPrice, nhanhPrice: price, priceOk: price === v.unitPrice,
		webStock: v.available, nhanhStock: stock, stockOk: stock === v.available,
	};
});
const lists = await nhanh("promotion/pricelist", { paginator: { size: 50 } });
const batches = await nhanh("promotion/batch", { paginator: { size: 50 } });
console.log(JSON.stringify({
	model: model.name, code: model.code, rows,
	pricelist: { code: lists.code, error: lists.errorCode, messages: lists.messages, items: (lists.data ?? []).map((l) => ({ id: l.id, name: l.name, status: l.status, startDate: l.startDate, endDate: l.endDate })) },
	batches: { code: batches.code, error: batches.errorCode, messages: batches.messages, items: (batches.data ?? []).map((b) => ({ id: b.id, name: b.name, status: b.status, valueType: b.valueType, value: b.value, startDate: b.startDate, endDate: b.endDate })) },
}, null, 1));
