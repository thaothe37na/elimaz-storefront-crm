import { ArrowRight } from "lucide-react";
import { notFound } from "next/navigation";
import { ProductCard } from "../../../components/ProductCard";
import { ProductDetails } from "../../../components/ProductDetails";
import { ProductReviews } from "../../../components/ProductReviews";
import { RecentlyViewed } from "../../../components/RecentlyViewed";
import Link from "../../../components/SmartLink";
import {
	collectionProducts,
	collections,
} from "../../../features/content/collections";
import { customerAuthAvailable } from "../../../server/auth/config";
import { readCommerce } from "../../../server/commerce/read";
import { CommerceError } from "../../../server/commerce/service";
import { siteConfig } from "../../../server/site/config";
export const dynamic = "force-dynamic";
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
	const all = api.catalog({ size: 100 }).items;
	// "Phối cùng": other pieces from the styling suggestions that include this model.
	const pairs = [
		...new Set(
			collections
				.map((c) => collectionProducts(c, all, 2))
				.filter((items) => items.some((p) => p.slug === product.slug))
				.flat()
				.filter((p) => p.slug !== product.slug),
		),
	];
	const firstVariant = product.variants[0]?.id;
	return (
		<>
			<ProductDetails
				key={product.id}
				product={product}
				freeShipThreshold={siteConfig().freeShipThreshold}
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
				initialColor={typeof mau === "string" ? mau : undefined}
			/>
			<ProductReviews
				slug={product.slug}
				name={product.name}
				variants={product.variants}
				accounts={customerAuthAvailable()}
			/>
			{pairs.length > 0 && (
				<section
					className="shell-container related-products"
					aria-labelledby="pairs-heading"
				>
					<div className="section-head">
						<h2 id="pairs-heading">Phối cùng</h2>
						<Link href="/bo-suu-tap" className="text-link">
							Xem gợi ý phối đồ <ArrowRight aria-hidden="true" />
						</Link>
					</div>
					<div className="product-grid">
						{pairs.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</section>
			)}
			<section className="shell-container related-products">
				<div className="section-head">
					<h2>Sản phẩm gợi ý</h2>
					<Link href="/san-pham" className="text-link">
						Xem tất cả <ArrowRight aria-hidden="true" />
					</Link>
				</div>
				<div className="product-grid">
					{all
						.filter(
							(p) =>
								p.id !== product.id &&
								p.mediaStatus === "AVAILABLE" &&
								!pairs.some((x) => x.id === p.id),
						)
						.slice(0, 5)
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
		const product = readCommerce().product((await params).slug);
		const description = `Khám phá màu sắc và kích cỡ của ${product.name} tại ELIMAZ.`;
		// Share card for Zalo/Facebook: the product's own first photo instead of the site card.
		const photo = Object.values(product.galleryByColor)[0]?.[0];
		return {
			title: product.name,
			description,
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
