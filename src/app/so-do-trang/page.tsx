import Link from "../../components/SmartLink";
import {
	COLLECTIONS,
	collectionHref,
} from "../../features/catalog/collections";
import { pages, pendingPages } from "../../features/content/config";
import { guides } from "../../features/content/guides";
import { readCommerce } from "../../server/commerce/read";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Sơ đồ trang",
	description:
		"Sơ đồ trang ELIMAZ: mọi danh mục thời trang công sở nữ, bộ sưu tập, chính sách mua hàng và trang hỗ trợ.",
	alternates: { canonical: "/so-do-trang" },
};
/** Every page a shopper can reach, grouped like the footer (approved footer 2026-10-23, legal row). */
export default function Page() {
	const categories = readCommerce().categories();
	const info = (slug: string) =>
		[
			pages[slug]?.title ?? pendingPages[slug]?.title ?? slug,
			"/thong-tin/" + slug,
		] as const;
	const groups: { title: string; links: (readonly [string, string])[] }[] = [
		{
			title: "Mua sắm",
			links: [
				["Trang chủ", "/"],
				["Tất cả sản phẩm", "/san-pham"],
				["Danh mục", "/danh-muc"],
				["Ưu đãi", "/uu-dai"],
				...COLLECTIONS.map((c) => [c.name, collectionHref(c.key)] as const),
				// 07/11 audit G4-19: top-level categories only (parents and children were mixed in one flat list).
				...categories
					.filter((c) => !c.parentId)
					.map((c) => [c.name, "/san-pham?categoryId=" + c.id] as const),
				["Tìm kiếm", "/tim-kiem"],
			],
		},
		{
			title: "Đơn hàng của bạn",
			links: [
				["Giỏ hàng", "/gio-hang"],
				["Tra cứu đơn hàng", "/tra-cuu"],
				["Yêu thích", "/yeu-thich"],
			],
		},
		{
			title: "Trợ giúp & hỗ trợ",
			links: [
				["Câu hỏi thường gặp", "/thong-tin/cau-hoi"],
				["Liên hệ ELIMAZ", "/thong-tin/lien-he"],
				["Hướng dẫn chọn size", "/thong-tin/chon-kich-co"],
				["Góp ý cho ELIMAZ", "/gop-y"],
				info("giao-hang"),
				info("doi-san-pham"),
				info("thanh-toan"),
				info("chinh-sach-gia"),
				info("kiem-hang"),
				info("khieu-nai"),
			],
		},
		{
			title: "Về ELIMAZ",
			links: [
				["Về ELIMAZ", "/thong-tin/ve-elimaz"],
				["Cẩm nang mặc đẹp", "/cam-nang"],
				...guides.map((g) => [g.title, "/cam-nang/" + g.slug] as const),
				["Cơ hội nghề nghiệp", "/tuyen-dung"],
			],
		},
		{
			title: "Pháp lý",
			links: [
				info("bao-mat"),
				info("dieu-khoan"),
				info("du-lieu-ca-nhan"),
				info("so-huu-tri-tue"),
			],
		},
	];
	return (
		<div className="narrow2 sitemap-page">
			<div className="crumbs breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<span>Sơ đồ trang</span>
			</div>
			<div className="page-h">
				<h1 className="h-disp">Sơ đồ trang</h1>
			</div>
			<div className="sitemap-groups">
				{groups.map((g) => (
					<section key={g.title} aria-labelledby={"sitemap-" + g.title}>
						<h2 id={"sitemap-" + g.title}>{g.title}</h2>
						<ul>
							{g.links.map(([name, href]) => (
								<li key={href}>
									<Link href={href}>{name}</Link>
								</li>
							))}
						</ul>
					</section>
				))}
			</div>
		</div>
	);
}
