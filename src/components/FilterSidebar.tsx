"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { categoryTree } from "../features/catalog/category-tree";
import { countMatches, type FacetRow } from "../features/catalog/facets";
import {
	type CatalogFilter,
	filterValues,
	SPEC_PARAM,
} from "../features/catalog/filters";
import { keepListInView } from "../features/catalog/keep-list-in-view";
import { sortSizes } from "../features/catalog/sizes";
import type { SpecOption } from "../features/catalog/specs";
import { colorLabel } from "../features/catalog/swatch";
import type { Category } from "../features/commerce/contracts";
import { ColorThumb } from "./lab/ColorThumb";
import { Icon } from "./lab/Icon";

/** Rows shown before "+ Xem thêm" in a long list. */
const SHOWN = 6;

/**
 * Laptop filter column (owner 04/11: "học theo shein"): on the left of the list from 1000px, every filter at once in
 * sections that fold with − / +: category, size, colour, the attributes from the CRM and the price. A choice applies at
 * once (the page reloads its list), long lists show six rows and "+ Xem thêm". Phones and tablets keep the chips and
 * the "Bộ lọc" sheet; the URL parameters are the same, so both stay in step.
 */
export function FilterSidebar({
	filters,
	facets,
	categories,
	specOptions,
	colorImages = {},
}: {
	filters: CatalogFilter;
	facets: FacetRow[];
	categories: Category[];
	specOptions: SpecOption[];
	colorImages?: Record<string, string>;
}) {
	const router = useRouter(),
		path = usePathname(),
		query = useSearchParams();
	const [pending, startTransition] = useTransition();
	const [closed, setClosed] = useState<string[]>([]),
		[more, setMore] = useState<string[]>([]),
		[colorQuery, setColorQuery] = useState(""),
		[catQuery, setCatQuery] = useState(""),
		[catOpen, setCatOpen] = useState(false),
		[openParents, setOpenParents] = useState<string[]>([]),
		[priceError, setPriceError] = useState("");
	// The ticks change at once; the list follows when the page has loaded (the column is re-created per filter).
	const [sizes, setSizes] = useState(filterValues(filters.variantSize)),
		[colors, setColors] = useState(filterValues(filters.color)),
		[categoryId, setCategoryId] = useState(filters.categoryId ?? ""),
		[specs, setSpecs] = useState<Record<string, string>>(
			Object.fromEntries(
				Object.entries(filters.specs ?? {}).map(([k, v]) => [k, String(v)]),
			),
		);
	const pairs = facets.flat().map((p) => p.split("|") as [string, string]);
	const sizeOptions = sortSizes(new Set(pairs.map(([, s]) => s)));
	const colorOptions = [...new Set(pairs.map(([c]) => c))].sort(
		(a, b) => countMatches(facets, [], [b]) - countMatches(facets, [], [a]),
	);
	const tree = categoryTree(categories);
	const any =
		sizes.length > 0 ||
		colors.length > 0 ||
		!!filters.categoryId ||
		filters.minPrice !== undefined ||
		filters.maxPrice !== undefined ||
		Object.keys(filters.specs ?? {}).length > 0;

	function go(change: (next: URLSearchParams) => void) {
		const next = new URLSearchParams(query.toString());
		change(next);
		next.delete("cursor");
		const search = next.toString();
		startTransition(() =>
			router.push(path + (search ? "?" + search : ""), { scroll: false }),
		);
		keepListInView();
	}
	const set = (key: string, values: string[]) =>
		go((next) => {
			if (values.length) next.set(key, values.join(","));
			else next.delete(key);
		});
	const flip = (list: string[], v: string) =>
		list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
	const toggleSection = (id: string) => setClosed((c) => flip(c, id));
	const isOpen = (id: string) => !closed.includes(id);
	const showAll = (id: string) => more.includes(id);

	const section = (id: string, title: string, body: React.ReactNode) => (
		<section className="fs-sec" key={id}>
			<button
				type="button"
				className="fs-h"
				aria-expanded={isOpen(id)}
				aria-controls={"fs-" + id}
				onClick={() => toggleSection(id)}
			>
				<span>{title}</span>
				<span className="fs-sign" aria-hidden="true">
					{isOpen(id) ? "−" : "+"}
				</span>
			</button>
			{isOpen(id) && (
				<div className="fs-b" id={"fs-" + id}>
					{body}
				</div>
			)}
		</section>
	);
	const moreButton = (id: string, total: number) =>
		total > SHOWN && (
			<button
				type="button"
				className="fs-more"
				onClick={() => setMore((m) => flip(m, id))}
			>
				{showAll(id) ? "− Thu gọn" : `+ Xem thêm (${total - SHOWN})`}
			</button>
		);

	const catBox = useRef<HTMLDivElement>(null);
	const catName = categories.find((c) => c.id === categoryId)?.name ?? "";
	useEffect(() => {
		if (!catOpen) return;
		const outside = (e: PointerEvent) => {
			if (!catBox.current?.contains(e.target as Node)) setCatOpen(false);
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key === "Escape") setCatOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		document.addEventListener("keydown", esc);
		return () => {
			document.removeEventListener("pointerdown", outside);
			document.removeEventListener("keydown", esc);
		};
	}, [catOpen]);
	const catRadio = (c: { id: string; name: string }, sub: boolean) => (
		<label key={c.id || "all"} className={"fs-row" + (sub ? " sub" : "")}>
			<input
				type="radio"
				name="fs-category"
				checked={categoryId === c.id}
				onChange={() => {
					setCategoryId(c.id);
					setCatOpen(false);
					setCatQuery("");
					set("categoryId", c.id ? [c.id] : []);
				}}
			/>
			<span>{c.name}</span>
		</label>
	);
	const shownColors = colorOptions.filter(
		(c) =>
			!colorQuery.trim() ||
			colorLabel(c)
				.toLocaleLowerCase("vi")
				.includes(colorQuery.trim().toLocaleLowerCase("vi")),
	);

	return (
		<aside
			className="fside filter-sidebar"
			aria-label="Bộ lọc sản phẩm"
			aria-busy={pending || undefined}
		>
			<div className="fs-top">
				<h2>Bộ lọc</h2>
				{any && (
					<button
						type="button"
						className="lnk"
						onClick={() =>
							go((next) => {
								for (const k of [...next.keys()])
									if (k !== "q" && k !== "sort") next.delete(k);
							})
						}
					>
						Xóa tất cả
					</button>
				)}
			</div>
			{categories.length > 0 &&
				section(
					"cat",
					"Loại sản phẩm",
					<>
						{/* Owner 05/11 ("bấm tìm mới hiện"): one box showing the chosen type; a tap opens a panel with a
						    search field and the list — parents only, each folding its sub-types out with a chevron —
						    that scrolls inside the panel. Picking a type, Esc or a tap outside closes it. */}
						<div className="fs-combo" ref={catBox}>
							<button
								type="button"
								className="fs-combo-btn"
								aria-expanded={catOpen}
								aria-controls="fs-cat-panel"
								onClick={() => setCatOpen((o) => !o)}
							>
								<Icon name="search" />
								<span>{catName || "Tất cả loại sản phẩm"}</span>
								<Icon name="down" />
							</button>
							{catOpen && (
								<div className="fs-combo-panel" id="fs-cat-panel">
									<label className="dd-search fs-search">
										<Icon name="search" />
										<input
											type="search"
											className="inp"
											placeholder="Tìm loại sản phẩm"
											aria-label="Tìm loại sản phẩm"
											value={catQuery}
											onChange={(e) => setCatQuery(e.target.value)}
											autoFocus
										/>
									</label>
									<div
										className="fs-list fs-tree"
										role="radiogroup"
										aria-label="Loại sản phẩm"
									>
										{catRadio({ id: "", name: "Tất cả" }, false)}
										{tree.map((c) => {
											const q = catQuery.trim().toLocaleLowerCase("vi");
											const hit = (n: string) =>
												!q || n.toLocaleLowerCase("vi").includes(q);
											const kids = c.children.filter((x) => hit(x.name));
											if (!hit(c.name) && !kids.length) return null;
											const chosenInside = c.children.some(
												(x) => x.id === categoryId,
											);
											const unfolded =
												!!q || chosenInside || openParents.includes(c.id);
											return (
												<div className="fs-node" key={c.id}>
													<div className="fs-parent">
														{catRadio(c, false)}
														{c.children.length > 0 && (
															<button
																type="button"
																className="fs-fold"
																aria-expanded={unfolded}
																aria-label={
																	(unfolded ? "Thu gọn " : "Mở ") + c.name
																}
																onClick={() =>
																	setOpenParents((o) => flip(o, c.id))
																}
															>
																<Icon name="down" />
															</button>
														)}
													</div>
													{unfolded &&
														(q ? kids : c.children).map((x) =>
															catRadio(x, true),
														)}
												</div>
											);
										})}
									</div>
								</div>
							)}
						</div>
					</>,
				)}
			{sizeOptions.length > 1 &&
				section(
					"size",
					"Size",
					<>
						<div className="fs-grid">
							{(showAll("size")
								? sizeOptions
								: sizeOptions.slice(0, SHOWN)
							).map((s) => {
								const n = countMatches(facets, [s], colors);
								return (
									<label key={s} className="fs-row">
										<input
											type="checkbox"
											checked={sizes.includes(s)}
											disabled={!n && !sizes.includes(s)}
											onChange={() => {
												setSizes(flip(sizes, s));
												set("variantSize", flip(sizes, s));
											}}
										/>
										<span>
											{s} <small>({n})</small>
										</span>
									</label>
								);
							})}
						</div>
						{moreButton("size", sizeOptions.length)}
					</>,
				)}
			{colorOptions.length > 1 &&
				section(
					"color",
					"Màu sắc",
					<>
						{colorOptions.length > 10 && (
							<label className="dd-search fs-search">
								<Icon name="search" />
								<input
									type="search"
									className="inp"
									placeholder="Tìm màu"
									aria-label="Tìm màu"
									value={colorQuery}
									onChange={(e) => setColorQuery(e.target.value)}
								/>
							</label>
						)}
						<div className="fs-list">
							{(showAll("color") || colorQuery
								? shownColors
								: shownColors.slice(0, SHOWN)
							).map((c) => {
								const n = countMatches(facets, sizes, [c]);
								return (
									<label key={c} className="fs-row">
										<input
											type="checkbox"
											checked={colors.includes(c)}
											disabled={!n && !colors.includes(c)}
											onChange={() => {
												setColors(flip(colors, c));
												set("color", flip(colors, c));
											}}
										/>
										<ColorThumb
											color={c}
											src={colorImages[c]}
											className="fs-sw"
										/>
										<span>
											{colorLabel(c)} <small>({n})</small>
										</span>
									</label>
								);
							})}
						</div>
						{!colorQuery && moreButton("color", colorOptions.length)}
					</>,
				)}
			{specOptions.map((o) =>
				section(
					"spec-" + o.key,
					o.name,
					<>
						<div className="fs-list" role="radiogroup" aria-label={o.name}>
							{(showAll("spec-" + o.key)
								? o.values
								: o.values.slice(0, SHOWN)
							).map((v) => (
								<label key={v.key} className="fs-row">
									<input
										type="checkbox"
										checked={(specs[o.key] ?? "") === v.key}
										onChange={() => {
											const on = (specs[o.key] ?? "") === v.key;
											setSpecs({ ...specs, [o.key]: on ? "" : v.key });
											set(SPEC_PARAM + o.key, on ? [] : [v.key]);
										}}
									/>
									<span>
										{v.value} <small>({v.count})</small>
									</span>
								</label>
							))}
						</div>
						{moreButton("spec-" + o.key, o.values.length)}
					</>,
				),
			)}
			{section(
				"price",
				"Khoảng giá",
				<form
					className="fs-price"
					key={`${filters.minPrice ?? ""}-${filters.maxPrice ?? ""}`}
					onSubmit={(e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget),
							min = String(data.get("minPrice") ?? ""),
							max = String(data.get("maxPrice") ?? "");
						if (min && max && Number(min) > Number(max)) {
							setPriceError("Giá từ phải nhỏ hơn hoặc bằng giá đến.");
							return;
						}
						setPriceError("");
						go((next) => {
							if (min) next.set("minPrice", min);
							else next.delete("minPrice");
							if (max) next.set("maxPrice", max);
							else next.delete("maxPrice");
						});
					}}
				>
					<div className="two">
						<input
							className="inp"
							type="number"
							name="minPrice"
							placeholder="Từ, ví dụ 200000"
							aria-label="Giá từ"
							min="0"
							step="1000"
							inputMode="numeric"
							defaultValue={filters.minPrice}
						/>
						<input
							className="inp"
							type="number"
							name="maxPrice"
							placeholder="Đến, ví dụ 500000"
							aria-label="Giá đến"
							min="0"
							step="1000"
							inputMode="numeric"
							defaultValue={filters.maxPrice}
						/>
					</div>
					{priceError && (
						<em role="alert" className="ferr field-error">
							{priceError}
						</em>
					)}
					<button type="submit" className="btn btn-line">
						Áp dụng
					</button>
				</form>,
			)}
		</aside>
	);
}
