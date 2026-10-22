import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
	NEW_ARRIVALS,
	editorialSort,
} from "../../../features/catalog/editorial";
import { ProductDetails } from "../../../components/ProductDetails";
import { ProductCard } from "../../../components/ProductCard";
import { RecentlyViewed } from "../../../components/RecentlyViewed";
import { ProductReviews } from "../../../components/ProductReviews";
import { collections } from "../../../features/content/collections";
import { readCommerce } from "../../../server/commerce/read";
import { CommerceError } from "../../../server/commerce/service";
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
	// "Phối cùng": other pieces from approved styling suggestions that include this model.
	const pairSlugs = [
		...new Set(
			collections
				.filter((c) => c.productSlugs.includes(product.slug))
				.flatMap((c) => c.productSlugs)
				.filter((s) => s !== product.slug),
		),
	];
	const pairs = pairSlugs
		.map((s) => all.find((p) => p.slug === s))
		.filter((p): p is NonNullable<typeof p> => Boolean(p));
	const firstVariant = product.variants[0]?.id;
	return (
		<>
			<ProductDetails
				key={product.id}
				product={product}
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
					{editorialSort(all, NEW_ARRIVALS)
						.filter(
							(p) =>
								p.id !== product.id &&
								p.mediaStatus === "AVAILABLE" &&
								!pairs.some((x) => x.id === p.id),
						)
						.slice(0, 4)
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
		return {
			title: product.name,
			description: `Khám phá màu sắc và kích cỡ của ${product.name} tại ELIMAZ.`,
		};
	} catch {
		return { title: "Sản phẩm" };
	}
}
