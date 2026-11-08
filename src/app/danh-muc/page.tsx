import { Crumbs } from "../../components/lab/Crumbs";
import { Shelf } from "../../components/lab/Shelf";
import { StateBlock } from "../../components/lab/StateBlock";
import Link from "../../components/SmartLink";
import {
	categoryScope,
	categoryTree,
	upcomingTopLevel,
} from "../../features/catalog/category-tree";
import { clip } from "../../features/seo/seo";
import { catalogAll, readCommerce } from "../../server/commerce/read";
export const dynamic = "force-dynamic";
export function generateMetadata() {
	let names: string[] = [];
	try {
		names = readCommerce()
			.categories()
			.filter((c) => !c.parentId)
			.map((c) => c.name);
	} catch {
		/* catalogue unavailable: the generic line below */
	}
	return {
		title: "Danh mục thời trang công sở nữ",
		description: clip(
			names.length
				? `Danh mục thời trang công sở nữ ELIMAZ: ${names.join(", ")}. Mẫu mới mỗi tuần, giá dễ chọn, giao toàn quốc.`
				: "Danh mục thời trang công sở nữ ELIMAZ: sơ mi, quần, chân váy, set bộ. Mẫu mới mỗi tuần, giao toàn quốc.",
		),
		alternates: { canonical: "/danh-muc" },
	};
}
/** Lab "Thanh lịch tối giản" category overview: every category that has products on sale, four each (a short row
 * ends with a tile to the category), then what is coming ("Sắp ra mắt"). */
export default function Page() {
	const api = readCommerce();
	// The whole catalogue (07/11 audit: the first 100 products only left categories short).
	const items = catalogAll(api).filter((p) => p.mediaStatus === "AVAILABLE");
	const categories = api.categories();
	const upcoming = api.upcomingCategories();
	// One section per top-level category; a parent (Áo nữ) shows its sub-categories' models.
	const tree = categoryTree(categories, upcoming);
	const sections = tree
		.map((c) => {
			const scope = categoryScope(categories, c.id);
			return {
				...c,
				products: items.filter((p) => scope.has(p.categoryId)),
				count: catalogAll(api, { categoryId: c.id }).length,
			};
		})
		.filter((c) => c.products.length);
	const soon = [
		...upcomingTopLevel(categories, upcoming).map(
			(c) => [c, "Danh mục mới"] as const,
		),
		...tree.flatMap((t) =>
			t.children.filter((c) => c.soon).map((c) => [c, t.name] as const),
		),
	];
	return (
		<>
			<Crumbs trail={[["Trang chủ", "/"], ["Danh mục"]]} />
			{/* 07/11 audit G1-16: a plain title and a row of the categories with their model counts that jumps to each
			    shelf (reaching "Đẹp ở nhà" took about 3,800px of scrolling on a phone). */}
			<div className="page-h">
				<h1 className="h-disp">Danh mục</h1>
			</div>
			{sections.length > 1 && (
				<nav className="cat-jump wrapx" aria-label="Đi tới danh mục">
					{sections.map((c) => (
						<a key={c.id} className="chip" href={"#sec-" + c.id}>
							{c.name} <small>{c.count}</small>
						</a>
					))}
				</nav>
			)}
			{sections.length ? (
				sections.map((c, n) => {
					const href = "/san-pham?categoryId=" + encodeURIComponent(c.id);
					const kids = c.children.filter((x) => !x.soon).map((x) => x.name);
					return (
						<section
							key={c.id}
							id={"sec-" + c.id}
							className="sec wrapx cat-shelf"
							aria-labelledby={"cat-" + c.id}
						>
							<div className="sec-h">
								<div>
									{kids.length > 0 && (
										<span className="eyebrow">{kids.join(" · ")}</span>
									)}
									<h2 className="h-disp" id={"cat-" + c.id}>
										{c.name}
									</h2>
								</div>
								<Link href={href}>Xem danh mục</Link>
							</div>
							<Shelf
								items={c.products.slice(0, 6)}
								href={href}
								label={"Xem tất cả " + c.name}
								priority={n === 0 ? 2 : 0}
							/>
						</section>
					);
				})
			) : (
				<StateBlock icon="box" title="Sản phẩm đang được cập nhật." />
			)}
			{soon.length > 0 && (
				<section className="sec wrapx soonsec" aria-labelledby="soon-heading">
					<div className="sec-h">
						<div>
							<span className="eyebrow">Sắp ra mắt</span>
							<h2 className="h-disp" id="soon-heading">
								Đang chuẩn bị
							</h2>
						</div>
					</div>
					<div className="soongrid">
						{soon.map(([c, where]) => (
							<div key={c.id} className="sooncard">
								<span className="eyebrow">{where}</span>
								<b className="h-disp">{c.name}</b>
								<small>
									Sắp ra mắt · quan tâm Zalo OA để nhận tin đầu tiên
								</small>
							</div>
						))}
					</div>
				</section>
			)}
		</>
	);
}
