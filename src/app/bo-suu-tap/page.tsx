import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { readCommerce } from "../../server/commerce/read";
import { collections } from "../../features/content/collections";
import { CollectionArtwork } from "../../components/CollectionArtwork";
export const dynamic = "force-dynamic";
export const metadata = { title: "Bộ sưu tập" };
export default function CollectionsPage() {
	const products = readCommerce().catalog({ size: 100 }).items;
	return (
		<div className="shell-container collections-page">
			<div className="page-heading">
				<p className="kicker">BỘ SƯU TẬP</p>
				<h1>Những gợi ý của ELIMAZ</h1>
				<p className="muted">
					Khám phá từng nhóm gợi ý, chọn màu và kích cỡ riêng ở mỗi thiết kế.
				</p>
			</div>
			<div className="collection-entries">
				{collections.map((collection) => (
					<section className="collection-entry" key={collection.slug}>
						<CollectionArtwork
							products={collection.productSlugs.flatMap((slug) =>
								products.filter((p) => p.slug === slug),
							)}
						/>
						<div className="collection-entry-copy">
							<p className="kicker">GỢI Ý KẾT HỢP</p>
							<h2>{collection.title}</h2>
							<p>{collection.description}</p>
							<Link
								className="button secondary"
								href={"/bo-suu-tap/" + collection.slug}
								aria-label={"Khám phá gợi ý " + collection.title}
							>
								Khám phá gợi ý<ArrowRight size={17} />
							</Link>
						</div>
					</section>
				))}
			</div>
		</div>
	);
}
