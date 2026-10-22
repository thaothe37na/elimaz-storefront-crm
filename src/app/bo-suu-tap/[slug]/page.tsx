import { ArrowRight } from "lucide-react";
import { notFound } from "next/navigation";
import { CollectionArtwork } from "../../../components/CollectionArtwork";
import { ProductCard } from "../../../components/ProductCard";
import Link from "../../../components/SmartLink";
import {
	collectionProducts,
	collections,
} from "../../../features/content/collections";
import { readCommerce } from "../../../server/commerce/read";
export const dynamic = "force-dynamic";
export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	return {
		title: collections.find((c) => c.slug === slug)?.title ?? "Bộ sưu tập",
	};
}
export default async function Page({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	const collection = collections.find((c) => c.slug === slug);
	if (!collection) notFound();
	const all = readCommerce().catalog({ size: 100 }).items;
	const items = collectionProducts(collection, all, 4);
	return (
		<div className="shell-container collection-detail">
			<div className="breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<Link href="/bo-suu-tap">Bộ sưu tập</Link>
			</div>
			<section className="collection-entry collection-cover">
				<CollectionArtwork products={items.slice(0, 2)} priority />
				<div className="collection-entry-copy">
					<p className="kicker">ELIMAZ · GỢI Ý KẾT HỢP</p>
					<h1>{collection.title}</h1>
					<p>{collection.description}</p>
				</div>
			</section>
			<section className="collection-editorial-note">
				<h2>Lựa chọn riêng cho bạn</h2>
				<p>{collection.copy}</p>
			</section>
			<section>
				<h2>Các thiết kế trong gợi ý</h2>
				<div className="product-grid">
					{items.map((p) => (
						<ProductCard key={p.id} product={p} />
					))}
				</div>
				<p className="collection-pricing-note">
					Giá hiển thị theo từng sản phẩm. Chọn màu và size tại trang chi tiết
					trước khi thêm giỏ.
				</p>
			</section>
			<section className="collection-other-links">
				<h2>Khám phá gợi ý khác</h2>
				{collections
					.filter((c) => c.slug !== slug)
					.map((c) => (
						<Link key={c.slug} href={"/bo-suu-tap/" + c.slug}>
							<strong>{c.title}</strong>
							<span>{c.description}</span>
							<ArrowRight size={20} />
						</Link>
					))}
			</section>
		</div>
	);
}
