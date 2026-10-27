import { ArrowRight, MessageCircle, RefreshCw, Truck } from "lucide-react";
import { notFound } from "next/navigation";
import Image from "../../../components/Photo";
import { ProductCard } from "../../../components/ProductCard";
import Link from "../../../components/SmartLink";
import { colorLabel, swatchStyle } from "../../../features/catalog/swatch";
import type { PublicProduct } from "../../../features/commerce/contracts";
import { delivery, vnd } from "../../../features/content/config";
import { readCommerce } from "../../../server/commerce/read";
import { siteConfig } from "../../../server/site/config";
import { DraftRail } from "./DraftRail";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Trang chủ (bản nháp)",
	robots: { index: false, follow: false },
};
const order = ["Áo", "Chân váy", "Quần"];
const tagline: Record<string, string> = {
	Áo: "Sơ mi cổ sen, cổ đức cho mỗi ngày đi làm",
	"Chân váy": "Chữ A, bút chì, dáng dài thanh lịch",
	Quần: "Ống suông gọn gàng, dễ phối",
};
const photo = (p: PublicProduct | undefined) =>
	p ? Object.values(p.galleryByColor)[0]?.[0] : undefined;
/** Draft home (22/10) for the owner to review: editorial layout on real catalog data. Not linked from the site. */
export default function Page() {
	// Draft layouts are for review on staging only, never on the public live site.
	if (process.env.DEPLOYMENT_STAGE === "live") notFound();
	const api = readCommerce();
	const items = api
		.catalog({ size: 100 })
		.items.filter((p) => p.mediaStatus === "AVAILABLE");
	const categories = api
		.categories()
		.map((c) => ({
			...c,
			products: items.filter((p) => p.categoryId === c.id),
		}))
		.filter((c) => c.products.length)
		.sort((a, b) => {
			const ia = order.indexOf(a.name),
				ib = order.indexOf(b.name);
			return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
		});
	const byName = (name: string) =>
		categories.find((c) => c.name === name)?.products ?? [];
	const shirts = byName("Áo"),
		skirts = byName("Chân váy"),
		pants = byName("Quần");
	const hero = [
		skirts[0] ?? items[0],
		shirts[0] ?? items[1],
		pants[0] ?? shirts[1] ?? items[2],
	];
	const fresh = items.slice(0, 10);
	const look = { top: shirts[1] ?? shirts[0], bottom: skirts[1] ?? skirts[0] };
	const colorCount = new Map<string, number>();
	for (const p of items)
		for (const c of new Set(p.variants.map((v) => v.color)))
			colorCount.set(c, (colorCount.get(c) ?? 0) + 1);
	const colors = [...colorCount.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 8);
	const shown = new Set(fresh.map((p) => p.id));
	const curated = items.filter((p) => !shown.has(p.id)).slice(0, 4);
	const heroMain = photo(hero[0]);
	return (
		<div className="draft-home">
			<p className="draft-flag">
				Bản nháp trang chủ · chỉ để duyệt, chưa thay trang thật
			</p>
			<section className="dh-hero" aria-labelledby="dh-hero-title">
				<div className="dh-hero-main">
					{heroMain && (
						<Image
							src={heroMain.url}
							alt={heroMain.alt}
							fill
							priority
							sizes="(min-width:1000px) 58vw, 100vw"
						/>
					)}
					<div className="dh-hero-copy">
						<p className="dh-kicker">ELIMAZ · THỜI TRANG CÔNG SỞ NỮ</p>
						<h1 id="dh-hero-title">
							Thanh lịch,
							<br />
							từ thứ Hai.
						</h1>
						<p>Sơ mi, chân váy và quần âu được chọn để phối nhanh mỗi sáng.</p>
						<div className="dh-actions">
							<Link className="dh-btn light" href="/san-pham?sort=newest">
								Mua hàng mới <ArrowRight size={16} aria-hidden="true" />
							</Link>
							<Link className="dh-btn ghost" href="/danh-muc">
								Xem danh mục
							</Link>
						</div>
					</div>
				</div>
				<div className="dh-hero-side">
					{hero.slice(1).map((p) => {
						const img = photo(p);
						return p && img ? (
							<Link
								key={p.id}
								href={"/san-pham/" + p.slug}
								className="dh-hero-tile"
							>
								<Image
									src={img.url}
									alt={img.alt}
									fill
									sizes="(min-width:1000px) 21vw, 50vw"
								/>
								<span>{p.name}</span>
							</Link>
						) : null;
					})}
				</div>
			</section>
			<ul className="dh-usp" aria-label="Cam kết ELIMAZ">
				<li>
					<Truck aria-hidden="true" /> Giao hàng {delivery.minDays}–
					{delivery.maxDays} ngày
					{siteConfig().freeShipThreshold
						? ` · miễn phí từ ${vnd(siteConfig().freeShipThreshold as number)}`
						: ""}
				</li>
				<li>
					<RefreshCw aria-hidden="true" /> Đổi size, đổi màu trong 7 ngày
				</li>
				<li>
					<MessageCircle aria-hidden="true" /> Tư vấn size qua Zalo 8:30–17:30
				</li>
			</ul>
			<section className="dh-section" aria-labelledby="dh-cat">
				<div className="dh-head">
					<h2 id="dh-cat">Mua theo danh mục</h2>
				</div>
				<div className="dh-cats">
					{categories.map((c) => {
						const img = photo(c.products[0]);
						return (
							<Link
								key={c.id}
								href={"/san-pham?categoryId=" + c.id}
								className="dh-cat"
							>
								{img && (
									<Image
										src={img.url}
										alt=""
										fill
										sizes="(min-width:1000px) 33vw, 80vw"
									/>
								)}
								<div>
									<h3>{c.name}</h3>
									<p>{tagline[c.name] ?? c.products.length + " mẫu"}</p>
									<span>
										{c.products.length} mẫu{" "}
										<ArrowRight size={14} aria-hidden="true" />
									</span>
								</div>
							</Link>
						);
					})}
				</div>
			</section>
			<section className="dh-section" aria-labelledby="dh-new">
				<div className="dh-head">
					<div>
						<p className="dh-kicker dark">VỪA VỀ</p>
						<h2 id="dh-new">Hàng mới tuần này</h2>
					</div>
					<Link className="text-link" href="/san-pham?sort=newest">
						Xem tất cả <ArrowRight size={16} aria-hidden="true" />
					</Link>
				</div>
				<DraftRail label="Hàng mới">
					{fresh.map((p, i) => (
						<div className="dh-rail-item" key={p.id}>
							<ProductCard product={p} priority={i < 2} />
						</div>
					))}
				</DraftRail>
			</section>
			{look.top && look.bottom && (
				<section className="dh-look" aria-labelledby="dh-look">
					<div className="dh-look-copy">
						<p className="dh-kicker">GỢI Ý PHỐI ĐỒ</p>
						<h2 id="dh-look">Một bộ cho cả tuần làm việc</h2>
						<p>
							Sơ mi sáng màu đi cùng chân váy trơn: thay áo, giữ váy, đủ năm
							ngày không trùng.
						</p>
					</div>
					<div className="dh-look-grid">
						<ProductCard product={look.top} />
						<span className="dh-plus" aria-hidden="true">
							+
						</span>
						<ProductCard product={look.bottom} />
					</div>
				</section>
			)}
			{colors.length > 2 && (
				<section className="dh-section" aria-labelledby="dh-colors">
					<div className="dh-head">
						<h2 id="dh-colors">Chọn theo màu</h2>
					</div>
					<div className="dh-colors">
						{colors.map(([c, n]) => (
							<Link key={c} href={"/san-pham?color=" + encodeURIComponent(c)}>
								<span className="dh-dot" style={swatchStyle(c)} />
								<strong>{colorLabel(c)}</strong>
								<small>{n} mẫu</small>
							</Link>
						))}
					</div>
				</section>
			)}
			{curated.length > 0 && (
				<section className="dh-section" aria-labelledby="dh-curated">
					<div className="dh-head">
						<h2 id="dh-curated">ELIMAZ gợi ý</h2>
						<Link className="text-link" href="/san-pham">
							Xem tất cả <ArrowRight size={16} aria-hidden="true" />
						</Link>
					</div>
					<div className="product-grid">
						{curated.map((p) => (
							<ProductCard key={p.id} product={p} />
						))}
					</div>
				</section>
			)}
			<section className="dh-brand">
				<p className="dh-kicker">ELIMAZ · HÀ NỘI</p>
				<p className="dh-quote">
					“Mặc đẹp đi làm không cần cầu kỳ — chỉ cần đúng phom, đúng chất liệu.”
				</p>
				<Link className="dh-btn light" href="/thong-tin/ve-elimaz">
					Câu chuyện ELIMAZ <ArrowRight size={16} aria-hidden="true" />
				</Link>
			</section>
		</div>
	);
}
