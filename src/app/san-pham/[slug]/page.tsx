import { notFound } from "next/navigation";
import { JsonLd } from "../../../components/JsonLd";
import { ProductCard } from "../../../components/ProductCard";
import { ProductDetails } from "../../../components/ProductDetails";
import { ProductReviews } from "../../../components/ProductReviews";
import { RecentlyViewed } from "../../../components/RecentlyViewed";
import Link from "../../../components/SmartLink";
import type { PublicProduct } from "../../../features/commerce/contracts";
import {
	breadcrumbJsonLd,
	categoryTrail,
	productDescription,
	productJsonLd,
	siteOrigin,
} from "../../../features/seo/seo";
import { customerAuthAvailable } from "../../../server/auth/config";
import { readCommerce } from "../../../server/commerce/read";
import { CommerceError } from "../../../server/commerce/service";
import { articleLines } from "../../../server/crm/mapping";
import { crmSettings } from "../../../server/crm/settings";
import { siteConfig } from "../../../server/site/config";
export const dynamic = "force-dynamic";
/** For search engines: a model with an article but no "Mô tả ngắn" is described by the article's own lines, headings aside. */
const withText = (product: PublicProduct, article: string): PublicProduct =>
	product.description?.length || !article
		? product
		: {
				...product,
				description: articleLines(
					article.replace(/<(h[1-6])>.*?<\/\1>/gs, ""),
				).slice(0, 20),
			};
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string }>;
	searchParams: Promise<{ mau?: string }>;
}) {
	const { slug } = await params,
		{ mau } = await searchParams;
	const api = readCommerce();
	let product;
	try {
		product = api.product(slug);
	} catch (e) {
		if (e instanceof CommerceError && e.code === "NOT_FOUND") notFound();
		throw e;
	}
	// first page on purpose: the rail below shows the 8 newest other models.
	const all = api.catalog({ size: 100 }).items;
	const firstVariant = product.variants[0]?.id;
	const article = api.article(product.id);
	const origin = siteOrigin();
	const trail = categoryTrail(product, api.categories());
	return (
		<>
			<JsonLd
				data={[
					productJsonLd(withText(product, article), {
						origin,
						categoryName: trail.at(-1)?.name,
					}),
					breadcrumbJsonLd(origin, [
						...trail,
						{ name: product.name, path: `/san-pham/${product.slug}` },
					]),
				]}
			/>
			<ProductDetails
				key={product.id}
				product={product}
				article={article}
				freeShipThreshold={siteConfig().freeShipThreshold}
				flashSale={crmSettings().flashSaleEnabled}
				deliveryEstimate={(() => {
					try {
						return api.deliveryEstimate();
					} catch {
						return null;
					}
				})()}
				categoryName={
					api.categories().find((c) => c.id === product.categoryId)?.name ??
					"Sản phẩm"
				}
				parentCategory={(() => {
					// CRM "Danh mục cha" (Áo nữ above Sơ mi nữ) leads the breadcrumb.
					const all = api.categories();
					const parentId = all.find(
						(c) => c.id === product.categoryId,
					)?.parentId;
					return all.find((c) => c.id === parentId);
				})()}
				initialColor={typeof mau === "string" ? mau : undefined}
			/>
			<ProductReviews
				slug={product.slug}
				name={product.name}
				variants={product.variants}
				accounts={customerAuthAvailable()}
			/>
			<section
				className="sec wrapx related-products"
				aria-labelledby="related-heading"
			>
				<div className="sec-h">
					<div>
						<span className="eyebrow">Phối cùng</span>
						<h2 className="h-disp" id="related-heading">
							Sản phẩm gợi ý
						</h2>
					</div>
					<Link href={"/san-pham?categoryId=" + product.categoryId}>
						Xem tất cả
					</Link>
				</div>
				<div className="rail">
					{all
						.filter((p) => p.id !== product.id && p.mediaStatus === "AVAILABLE")
						.slice(0, 8)
						.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
				</div>
			</section>
			{firstVariant && (
				<RecentlyViewed
					current={{ slug: product.slug, variantId: firstVariant }}
				/>
			)}
		</>
	);
}

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	try {
		const api = readCommerce();
		const product = api.product((await params).slug);
		// Price, colours, sizes and the first line of the CRM description (was one template line for every model).
		const description = productDescription(
			withText(product, api.article(product.id)),
		);
		// Share card for Zalo/Facebook: the product's own first photo instead of the site card.
		const photo = Object.values(product.galleryByColor)[0]?.[0];
		return {
			title: product.name,
			description,
			// ?mau=<colour> opens the same model on another colour: one indexed URL per model.
			alternates: { canonical: `/san-pham/${product.slug}` },
			openGraph: {
				type: "website",
				siteName: "ELIMAZ",
				locale: "vi_VN",
				title: `${product.name} · ELIMAZ`,
				description,
				url: `/san-pham/${product.slug}`,
				...(photo ? { images: [{ url: photo.url, alt: photo.alt }] } : {}),
			},
		};
	} catch {
		return { title: "Sản phẩm" };
	}
}
