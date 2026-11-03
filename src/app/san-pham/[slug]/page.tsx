import { notFound } from "next/navigation";
import { ProductCard } from "../../../components/ProductCard";
import { ProductDetails } from "../../../components/ProductDetails";
import { ProductReviews } from "../../../components/ProductReviews";
import { RecentlyViewed } from "../../../components/RecentlyViewed";
import Link from "../../../components/SmartLink";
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
				parentCategory={(() => {
					// Nhanh "Danh mục cha" (Áo nữ above Sơ mi nữ) leads the breadcrumb.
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
