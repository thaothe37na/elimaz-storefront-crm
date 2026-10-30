"use client";
import { ChevronRight, History, Info, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { categoryTree } from "../features/catalog/category-tree";
import { soldLabel } from "../features/catalog/sold";
import { forgetSearches, recentSearches } from "../features/search/recent";
import { commerceRequest } from "../features/commerce/client";
import {
	type Category,
	catalogSchema,
	type PublicProduct,
} from "../features/commerce/contracts";
import Image from "./Photo";
import { money } from "./ProductCard";
import Link from "./SmartLink";

// Best sellers of the last 30 days, fetched once per visit when the empty panel first opens.
let bestSellers: Promise<PublicProduct[]> | null = null;
const loadBestSellers = () =>
	(bestSellers ??= commerceRequest(
		"catalog?" + new URLSearchParams({ size: "4", sort: "best-selling" }),
		catalogSchema,
		{ method: "GET" },
	)
		.then((d) => d.items.filter((p) => soldLabel(p.soldRecently)))
		.catch(() => {
			bestSellers = null;
			return [];
		}));
export function SearchPreview({
	query,
	categories = [],
	keywords = [],
	categoryImages = {},
	onQuery,
	onNavigate,
}: {
	query: string;
	categories?: Category[];
	/** A photo per category, for the category tiles. */
	categoryImages?: Record<string, { url: string; alt: string }>;
	/** Best-seller names and categories from the shop's data (features/catalog/search-keywords.ts). */
	keywords?: string[];
	onQuery: (query: string) => void;
	onNavigate: () => void;
}) {
	const [result, setResult] = useState<{
			query: string;
			items: PublicProduct[];
			total: number;
		} | null>(null),
		[status, setStatus] = useState<"loading" | "ready" | "error">("loading"),
		[revision, setRevision] = useState(0),
		[best, setBest] = useState<PublicProduct[]>([]),
		[recent, setRecent] = useState<string[]>([]);
	// Read after mount: the list lives in this browser only (features/search/recent.ts).
	useEffect(() => setRecent(recentSearches()), []);
	const term = query.trim();
	useEffect(() => {
		if (term) return;
		let live = true;
		loadBestSellers().then((items) => live && setBest(items));
		return () => {
			live = false;
		};
	}, [term]);
	useEffect(() => {
		if (!term) return;
		const controller = new AbortController();
		const timer = setTimeout(() => {
			setStatus("loading");
			commerceRequest(
				"catalog?" + new URLSearchParams({ size: "4", q: term }),
				catalogSchema,
				{ method: "GET", signal: controller.signal },
			)
				.then((data) => {
					if (!controller.signal.aborted) {
						setResult({ query: term, items: data.items, total: data.total });
						setStatus("ready");
					}
				})
				.catch(() => {
					if (!controller.signal.aborted) setStatus("error");
				});
		}, 250);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [term, revision]);
	if (!term) {
		const tree = categoryTree(categories).flatMap((c) => [c, ...c.children]);
		return (
			<section
				className="search-preview search-start"
				aria-label="Gợi ý tìm kiếm"
			>
				<div className="search-start-main">
					{recent.length > 0 && (
						<div className="search-block">
							<div className="search-block-head">
								<p className="search-label">Tìm gần đây</p>
								<button
									type="button"
									className="search-clear"
									onClick={() => {
										forgetSearches();
										setRecent([]);
									}}
								>
									Xóa
								</button>
							</div>
							<div className="search-keywords">
								{recent.map((q) => (
									<button type="button" key={q} onClick={() => onQuery(q)}>
										<History aria-hidden="true" />
										{q}
									</button>
								))}
							</div>
						</div>
					)}
					{keywords.length > 0 && (
						<div className="search-block">
							<p className="search-label">Gợi ý tìm kiếm</p>
							<div className="search-keywords">
								{keywords.map((q) => (
									<button type="button" key={q} onClick={() => onQuery(q)}>
										<Search aria-hidden="true" />
										{q}
									</button>
								))}
							</div>
						</div>
					)}
					{/* Every category Nhanh has with products, parents first: one tap to its list. */}
					{tree.length > 0 && (
						<div className="search-block">
							<p className="search-label">Khám phá theo danh mục</p>
							<div className="search-suggestions search-cats">
								{tree.map((c) => (
									<Link
										key={c.id}
										href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
										onClick={onNavigate}
										className="search-cat"
									>
										<span className="search-cat-photo">
											{categoryImages[c.id] ? (
												<Image
													src={categoryImages[c.id].url}
													alt=""
													fill
													sizes="44px"
												/>
											) : (
												<span aria-hidden="true">E</span>
											)}
										</span>
										<span className="search-cat-name">{c.name}</span>
									</Link>
								))}
							</div>
						</div>
					)}
				</div>
				{best.length > 0 && (
					<div className="search-block search-start-best">
						<p className="search-label">Bán chạy 30 ngày qua</p>
						<div className="search-best">
							{best.map((product) => {
								const photo = Object.values(product.galleryByColor)[0]?.[0];
								const prices = product.variants.map((v) => v.unitPrice);
								const sales = product.variants.flatMap((v) =>
									v.saleUnitPrice !== undefined ? [v.saleUnitPrice] : [],
								);
								const price = prices.length ? Math.min(...prices) : undefined;
								const sale = sales.length ? Math.min(...sales) : undefined;
								return (
									<Link
										key={product.id}
										href={"/san-pham/" + product.slug}
										className="search-best-item"
										onClick={onNavigate}
									>
										<span className="search-best-image">
											{photo && (
												<Image src={photo.url} alt="" fill sizes="160px" />
											)}
										</span>
										<span className="search-best-name">{product.name}</span>
										{price !== undefined && (
											<span
												className={
													"search-best-price" +
													(sale !== undefined ? " is-sale" : "")
												}
											>
												{money(sale ?? price)}
												{sale !== undefined && <s>{money(price)}</s>}
											</span>
										)}
										{soldLabel(product.soldRecently) && (
											<small className="search-sold">
												{soldLabel(product.soldRecently)?.replace(
													" trong 30 ngày",
													"",
												)}
											</small>
										)}
									</Link>
								);
							})}
						</div>
					</div>
				)}
			</section>
		);
	}
	const ready = status === "ready" && result?.query === term;
	const category = (id: string) => categories.find((c) => c.id === id)?.name;
	return (
		<section
			className="search-preview"
			aria-label="Gợi ý sản phẩm"
			aria-busy={!ready && status !== "error"}
			aria-live="polite"
		>
			{status === "error" ? (
				<div className="inline-state" role="status">
					<Info aria-hidden="true" />
					<h3>Chưa thể tìm lúc này</h3>
					<p>
						Từ khóa đã nhập vẫn được giữ. Thử lại hoặc khám phá theo danh mục.
					</p>
					<button
						className="button secondary"
						type="button"
						onClick={() => {
							setStatus("loading");
							setRevision((x) => x + 1);
						}}
						aria-label="Thử lại tìm kiếm"
					>
						Thử lại
					</button>
				</div>
			) : !result ? (
				<p className="search-label" role="status">
					Đang tìm sản phẩm…
				</p>
			) : ready && !result.items.length ? (
				<div className="inline-state" role="status">
					<h3>Chưa tìm thấy “{term}”</h3>
					<p>Thử tên ngắn hơn, mã sản phẩm hoặc một danh mục.</p>
					<button
						type="button"
						className="text-link"
						onClick={() => onQuery("")}
					>
						Xóa từ khóa
					</button>
				</div>
			) : (
				<>
					{/* While the next term loads, the previous matches stay (dimmed) so the panel does not jump. */}
					<p className="search-label" role="status">
						{ready ? `${result.total} sản phẩm phù hợp` : "Đang tìm sản phẩm…"}
					</p>
					<div className={"search-matches" + (ready ? "" : " is-stale")}>
						{result.items.map((product) => {
							const photo = Object.values(product.galleryByColor)[0]?.[0];
							const price = product.variants[0]?.unitPrice;
							const meta = [product.code, category(product.categoryId)]
								.filter(Boolean)
								.join(" · ");
							return (
								<Link
									key={product.id}
									href={"/san-pham/" + product.slug}
									className="search-preview-item"
									onClick={onNavigate}
								>
									<div className="search-preview-image">
										{photo ? (
											<Image src={photo.url} alt="" fill sizes="58px" />
										) : (
											<span>ELIMAZ</span>
										)}
									</div>
									<div>
										<strong>{product.name}</strong>
										{meta && <small>{meta}</small>}
										{price !== undefined && <span>{money(price)}</span>}
									</div>
									<ChevronRight aria-hidden="true" />
								</Link>
							);
						})}
					</div>
					<Link
						href={"/tim-kiem?q=" + encodeURIComponent(term)}
						onClick={onNavigate}
						className="button secondary search-all"
					>
						Xem tất cả kết quả
					</Link>
				</>
			)}
		</section>
	);
}
