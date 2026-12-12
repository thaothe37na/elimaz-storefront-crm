"use client";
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
import { Price } from "./lab/Price";
import { StateBlock } from "./lab/StateBlock";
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
				"catalog?" + new URLSearchParams({ size: "6", q: term }),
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
	const thumb = (product: PublicProduct) => {
		const photo = Object.values(product.galleryByColor)[0]?.[0];
		return (
			<span className="th">
				{photo && (
					<Image
						src={photo.url}
						alt=""
						fill
						sizes="(min-width:1000px) 180px, 56px"
					/>
				)}
			</span>
		);
	};
	const prices = (product: PublicProduct) => {
		const list = product.variants.map((v) => v.unitPrice);
		const sales = product.variants.flatMap((v) =>
			v.saleUnitPrice !== undefined ? [v.saleUnitPrice] : [],
		);
		return list.length ? (
			<Price
				price={Math.min(...list)}
				sale={sales.length ? Math.min(...sales) : undefined}
			/>
		) : null;
	};
	// Lab "Thanh lịch tối giản" search panel (srchHTML): recent and suggested words · categories · best sellers.
	if (!term) {
		const tree = categoryTree(categories).flatMap((c) => [c, ...c.children]);
		return (
			<section
				className="srch-in search-preview search-start"
				aria-label="Gợi ý tìm kiếm"
			>
				<div className="srch-col">
					{recent.length > 0 && (
						<>
							<div className="srch-h">
								<span className="eyebrow">Tìm gần đây</span>
								<button
									type="button"
									className="lnk"
									onClick={() => {
										forgetSearches();
										setRecent([]);
									}}
								>
									Xóa
								</button>
							</div>
							<div className="chips wrap">
								{recent.map((q) => (
									<button
										type="button"
										className="chip"
										key={q}
										onClick={() => onQuery(q)}
									>
										{q}
									</button>
								))}
							</div>
						</>
					)}
					{keywords.length > 0 && (
						<>
							<div className="srch-h">
								<span className="eyebrow">Gợi ý tìm kiếm</span>
							</div>
							<div className="chips wrap search-keywords">
								{keywords.map((q) => (
									<button
										type="button"
										className="chip"
										key={q}
										onClick={() => onQuery(q)}
									>
										{q}
									</button>
								))}
							</div>
						</>
					)}
				</div>
				{/* Every category the CRM has with products, parents first: one tap to its list. */}
				{tree.length > 0 && (
					<div className="srch-col">
						<div className="srch-h">
							<span className="eyebrow">Khám phá theo danh mục</span>
						</div>
						<div className="srch-cats search-suggestions">
							{tree.map((c) => (
								<Link
									key={c.id}
									href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
									onClick={onNavigate}
									className="sc"
								>
									{categoryImages[c.id] && (
										<Image
											src={categoryImages[c.id].url}
											alt=""
											fill
											sizes="160px"
										/>
									)}
									<span>{c.name}</span>
								</Link>
							))}
						</div>
					</div>
				)}
				{best.length > 0 && (
					<div className="srch-col">
						<div className="srch-h">
							<span className="eyebrow">Bán chạy 30 ngày qua</span>
						</div>
						{best.map((product) => (
							<Link
								key={product.id}
								href={"/san-pham/" + product.slug}
								className="srow"
								onClick={onNavigate}
							>
								{thumb(product)}
								<span>
									<b>{product.name}</b>
									{soldLabel(product.soldRecently) && (
										<small>
											{soldLabel(product.soldRecently)?.replace(
												" trong 30 ngày",
												"",
											)}
										</small>
									)}
								</span>
								<span className="pr">{prices(product)}</span>
							</Link>
						))}
					</div>
				)}
			</section>
		);
	}
	const ready = status === "ready" && result?.query === term;
	const category = (id: string) => categories.find((c) => c.id === id)?.name;
	const fold = (x: string) =>
		x
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.replace(/đ/g, "d")
			.toLowerCase();
	const wordHits = keywords
		.filter((k) => fold(k).includes(fold(term)) && fold(k) !== fold(term))
		.slice(0, 6);
	const catHits = categories
		.filter((c) => fold(c.name).includes(fold(term)))
		.slice(0, 6);
	return (
		<section
			className="srch-in one search-preview"
			aria-label="Gợi ý sản phẩm"
			aria-busy={!ready && status !== "error"}
			aria-live="polite"
		>
			{status === "error" ? (
				<StateBlock
					icon="info"
					role="status"
					title="Chưa thể tìm lúc này"
					text="Từ khóa đã nhập vẫn được giữ. Thử lại hoặc khám phá theo danh mục."
				>
					<button
						className="btn btn-line"
						type="button"
						onClick={() => {
							setStatus("loading");
							setRevision((x) => x + 1);
						}}
						aria-label="Thử lại tìm kiếm"
					>
						Thử lại
					</button>
				</StateBlock>
			) : !result ? (
				<div className="srch-h">
					<span className="eyebrow" role="status">
						Đang tìm sản phẩm…
					</span>
				</div>
			) : ready && !result.items.length ? (
				<StateBlock
					icon="search"
					role="status"
					title={`Chưa tìm thấy “${term}”`}
					text="Thử tên ngắn hơn, mã sản phẩm hoặc một danh mục."
				>
					<button
						type="button"
						className="btn btn-line"
						onClick={() => onQuery("")}
					>
						Xóa từ khóa
					</button>
					{/* Owner 05/11: the search panel asks for the missing model too (topic "Sản phẩm"). */}
					<p className="state-fbk">
						Chưa có mẫu bạn tìm?{" "}
						<Link href="/gop-y?chu-de=product">Góp ý để ELIMAZ nhập về</Link>
					</p>
				</StateBlock>
			) : (
				<div className="srch-res">
					{/* Laptops (owner 04/11, review P1): matching words and categories on the left, product cards on the
					    right. Phones keep the rows. */}
					{(wordHits.length > 0 || catHits.length > 0) && (
						<aside className="srch-side">
							{wordHits.length > 0 && (
								<>
									<span className="eyebrow">Từ khóa gợi ý</span>
									{wordHits.map((q) => (
										<button
											type="button"
											key={q}
											className="srch-word"
											onClick={() => onQuery(q)}
										>
											{q}
										</button>
									))}
								</>
							)}
							{catHits.length > 0 && (
								<>
									<span className="eyebrow">Danh mục</span>
									{catHits.map((c) => (
										<Link
											key={c.id}
											href={"/san-pham?categoryId=" + encodeURIComponent(c.id)}
											onClick={onNavigate}
											className="srch-word"
										>
											{c.name}
										</Link>
									))}
								</>
							)}
						</aside>
					)}
					<div className="srch-main">
						{/* While the next term loads, the previous matches stay (dimmed) so the panel does not jump. */}
						<div className="srch-h">
							<span className="eyebrow" role="status">
								{ready
									? `${result.total} sản phẩm phù hợp`
									: "Đang tìm sản phẩm…"}
							</span>
						</div>
						<div className={"srch-hits" + (ready ? "" : " busy")}>
							{result.items.map((product) => {
								const meta = [product.code, category(product.categoryId)]
									.filter(Boolean)
									.join(" · ");
								return (
									<Link
										key={product.id}
										href={"/san-pham/" + product.slug}
										className="srow search-preview-item"
										onClick={onNavigate}
									>
										{thumb(product)}
										<span>
											<b>{product.name}</b>
											{meta && <small>{meta}</small>}
										</span>
										<span className="pr">{prices(product)}</span>
									</Link>
								);
							})}
						</div>
						<Link
							href={"/tim-kiem?q=" + encodeURIComponent(term)}
							onClick={onNavigate}
							className="btn btn-dark wide"
						>
							Xem tất cả kết quả
						</Link>
					</div>
				</div>
			)}
		</section>
	);
}
