// What the commerce service (service.ts) needs from the live shop source: the catalogue copy, live stock, addresses,
// carriers and promotions. The CRM (crm/source.ts) is the only live source since Task 222 (M5-39); COMMERCE_SOURCE
// picks it, the fixture runs locally and in tests. Only the members service.ts uses are here.
import type {
	Category,
	PublicProduct,
} from "../../features/commerce/contracts";
import type { PromotionSource } from "../promotions/source";

/** One province (parentId null) or ward of the address picker. */
export type LocationRow = { id: number; parentId: number | null; name: string };
/** "Dự kiến nhận hàng": typical to most days from order to delivery, and how many orders gave it. */
export type DeliveryWindow = {
	minDays: number;
	maxDays: number;
	orders: number;
};
export type Publication = "SELLABLE" | "OUT_OF_STOCK" | "HIDDEN";
export type SourceCatalog = {
	/** sourceModelId is the source's own model id (stripped before anything leaves the server). */
	products: (PublicProduct & { sourceModelId: number | string })[];
	categories: Category[];
	upcoming: Category[];
};
/** One SKU as checkout reads it; null from sourceVariant() = hidden or unknown (not orderable). */
export type SourceVariantView = {
	color: string | null;
	size: string | null;
	unitPrice: number;
	available: number;
	publication: Publication;
	weightGrams: number | null;
};
export type CarrierCatalogEntry = {
	carrierId: number;
	name: string;
	serviceName: string | null;
	account: string | null;
	orders: number;
	/** The carrier the CRM ticks first on the web. */
	preferred?: true;
};

export type CommerceSource = {
	catalog(): SourceCatalog;
	/** Safe article HTML of a listed product id, for its page only ("" when none). */
	article(productId: string): string;
	/** Sellable units per variant id right now (checkout); unknown ids count as 0. */
	liveAvailable(variantIds: string[]): Promise<Map<string, number>>;
	sourceVariant(variantId: string): SourceVariantView | null;
	/** Provinces (no parent) or the wards of one province. */
	addresses(parentId?: number): Promise<LocationRow[]>;
	validLocation(cityId: number, wardId: number): boolean;
	/** The CRM asks webShippingCarriers (60 s cache), hence the promise. */
	carrierCatalog(): Promise<CarrierCatalogEntry[]>;
	promotions: PromotionSource;
	deliveryEstimate(cityId?: number): DeliveryWindow | undefined;
	sourceName: string;
};
