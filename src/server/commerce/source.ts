// What the commerce service (service.ts) needs from a live shop source: the catalogue copy, live stock, addresses,
// shipping, orders and promotions. Nhanh (nhanh/source.ts) is one; the CRM (crm/source.ts, M5) is the other, picked
// by COMMERCE_SOURCE. Only the members service.ts uses are here (Task 211, M5-28).
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import type {
	CarrierChoice,
	DeliveryWindow,
	SourceVariant,
} from "../nhanh/mapping";
import type { OrderProjection } from "../nhanh/orders";
import type { LocationRow } from "../nhanh/store";
import type { PromotionSource } from "../promotions/source";

export type SourceCatalog = {
	/** sourceModelId is the source's own model id (stripped before anything leaves the server). */
	products: (PublicProduct & { sourceModelId: number | string })[];
	categories: Category[];
	upcoming: Category[];
};
/** One SKU as checkout reads it; null from sourceVariant() = hidden or unknown (not orderable). */
export type SourceVariantView = Pick<
	SourceVariant,
	"color" | "size" | "unitPrice" | "available" | "publication" | "weightGrams"
>;
export type ShippingChoiceInput = {
	weightGrams: number;
	merchandiseTotal: number;
	recipient: { cityId: number; wardId: number; address: string };
};
export type CarrierCatalogEntry = {
	carrierId: number;
	name: string;
	serviceName: string | null;
	account: string | null;
	orders: number;
	/** CRM only: the carrier the CRM ticks first on the web. */
	preferred?: true;
};
export type CreatedOrder = {
	sourceOrderId: number;
	trackingUrl: string | null | undefined;
};

export type CommerceSource = {
	catalog(): SourceCatalog;
	/** Sellable units per variant id right now (checkout); unknown ids count as 0. */
	liveAvailable(variantIds: string[]): Promise<Map<string, number>>;
	sourceVariant(variantId: string): SourceVariantView | null;
	/** Provinces (no parent) or the wards of one province. */
	addresses(parentId?: number): Promise<LocationRow[]>;
	validLocation(cityId: number, wardId: number): boolean;
	shippingChoices(
		input: ShippingChoiceInput,
	): Promise<(CarrierChoice & { carrierName: string })[]>;
	/** Nhanh answers from its copy; the CRM asks webShippingCarriers (60 s cache), hence the promise. */
	carrierCatalog(): CarrierCatalogEntry[] | Promise<CarrierCatalogEntry[]>;
	createOrder(payload: unknown): Promise<CreatedOrder>;
	findOrder(
		appOrderId: string,
		createdAtMs: number,
	): Promise<OrderProjection | null>;
	orderProjection(appOrderId: string): OrderProjection | null;
	promotions: PromotionSource;
	deliveryEstimate(cityId?: number): DeliveryWindow | undefined;
	depotId: number;
	sourceName: string;
};
