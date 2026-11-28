"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type CSSProperties, useRef, useState, useTransition } from "react";
import { categoryTree } from "../features/catalog/category-tree";
import type { FacetRow } from "../features/catalog/facets";
import {
	type CatalogFilter,
	filterValues,
	SPEC_PARAM,
} from "../features/catalog/filters";
import { keepListInView } from "../features/catalog/keep-list-in-view";
import type { SpecOption } from "../features/catalog/specs";
import type { Category } from "../features/commerce/contracts";
import { dropdownBelow } from "../features/ui/anchor";
import { Dialog } from "./Dialog";
import { Icon } from "./lab/Icon";
import { QuickFilters } from "./QuickFilters";

const sortOptions = [
	["newest", "Mới nhất"],
	["price-asc", "Giá tăng dần"],
	["price-desc", "Giá giảm dần"],
] as const;
export function CatalogControls({
	filters,
	total,
	categories = [],
	specOptions = [],
	facets = [],
	colorImages = {},
}: {
	filters: CatalogFilter;
	total: number;
	/** In-stock colour/size pairs per product of this category/search, for the Size / Màu chips. */
	facets?: FacetRow[];
	colorImages?: Record<string, string>;
	categories?: Category[];
	/** Attribute choices from the CRM (Chất liệu, Kiểu cổ…): one choice per attribute in the dialog. */
	specOptions?: SpecOption[];
}) {
	const router = useRouter(),
		path = usePathname(),
		query = useSearchParams();
	const [open, setOpen] = useState(false),
		[sortOpen, setSortOpen] = useState(false),
		[error, setError] = useState(""),
		[formKey, setFormKey] = useState(0),
		// While the filtered/sorted page loads, the toolbar is marked busy and the grid dims (CSS :has), so a tap is
		// acknowledged at once instead of nothing happening for up to a few hundred ms.
		[pending, startTransition] = useTransition();
	// Laptops: "Bộ lọc" and "Sắp xếp" open as a list right under their button (owner 04/11); phones and tablets keep
	// the sheet from the bottom.
	const filterButton = useRef<HTMLButtonElement>(null),
		sortButton = useRef<HTMLButtonElement>(null);
	const [filterAt, setFilterAt] = useState<CSSProperties>(),
		[sortAt, setSortAt] = useState<CSSProperties>(),
		[catQuery, setCatQuery] = useState("");
	// Size and colour live in the chips above the grid; the dialog keeps category, attributes and price.
	const active = (["minPrice", "maxPrice"] as const).filter(
		(k) => filters[k] !== undefined,
	);
	// Chosen attribute values, named as the CRM names them (a value no longer offered shows its URL key).
	const activeSpecs = Object.entries(filters.specs ?? {}).flatMap(
		([key, values]) =>
			filterValues(values).map((v) => ({
				param: SPEC_PARAM + key,
				key,
				value: v,
				label:
					specOptions
						.find((o) => o.key === key)
						?.values.find((x) => x.key === v)?.value ?? v,
			})),
	);
	const label = (k: (typeof active)[number]) =>
		k === "minPrice"
			? "Từ " + Number(filters.minPrice).toLocaleString("vi-VN") + "đ"
			: "Đến " + Number(filters.maxPrice).toLocaleString("vi-VN") + "đ";
	function go(next: URLSearchParams) {
		next.delete("cursor");
		const search = next.toString();
		startTransition(() =>
			router.push(path + (search ? "?" + search : ""), { scroll: false }),
		);
		keepListInView();
	}
	function change(key: string, value: string) {
		const next = new URLSearchParams(query.toString());
		if (value) next.set(key, value);
		else next.delete(key);
		go(next);
	}
	const sort = filters.sort ?? "newest";
	// Lab filter bar (fbar2): Size / Màu sắc chips on the left; count, "Bộ lọc" and the sort on the right; the chosen
	// price and attribute filters under it.
	return (
		<div className="fbar fbar2">
			<div className="tools">
				<QuickFilters
					facets={facets}
					colorImages={colorImages}
					sizes={filterValues(filters.variantSize)}
					colors={filterValues(filters.color)}
					onApply={(sizes, colors) => {
						const next = new URLSearchParams(query.toString());
						if (sizes.length) next.set("variantSize", sizes.join(","));
						else next.delete("variantSize");
						if (colors.length) next.set("color", colors.join(","));
						else next.delete("color");
						go(next);
					}}
				/>
				<div className="tr catalog-toolbar" aria-busy={pending || undefined}>
					<span className="cnt">{total} sản phẩm</span>
					<Dialog
						title="Bộ lọc"
						open={open}
						onOpenChange={(value) => {
							if (value) {
								setFilterAt(
									dropdownBelow(filterButton.current, 420, "right", 260),
								);
								setCatQuery("");
							}
							setOpen(value);
							setError("");
						}}
						className={filterAt ? "dd" : ""}
						style={filterAt}
						footer={
							<>
								<button
									type="button"
									className="btn btn-line"
									onClick={() => {
										setError("");
										const next = new URLSearchParams(query.toString());
										for (const k of ["minPrice", "maxPrice"]) next.delete(k);
										setFormKey((x) => x + 1);
										setOpen(false);
										go(next);
									}}
								>
									Đặt lại
								</button>
								<button
									className="btn btn-dark"
									type="submit"
									form="catalog-filter"
								>
									Xem kết quả
								</button>
							</>
						}
						trigger={
							<button
								ref={filterButton}
								type="button"
								className="toolchip"
								aria-label="Bộ lọc sản phẩm"
							>
								<Icon name="filter" />
								Bộ lọc
							</button>
						}
					>
						<form
							id="catalog-filter"
							key={formKey}
							className="filter-form"
							onSubmit={(e) => {
								e.preventDefault();
								const data = new FormData(e.currentTarget),
									min = String(data.get("minPrice") ?? ""),
									max = String(data.get("maxPrice") ?? "");
								if (min && max && Number(min) > Number(max)) {
									setError("Giá từ phải nhỏ hơn hoặc bằng giá đến.");
									return;
								}
								const next = new URLSearchParams(query.toString());
								for (const key of [
									"categoryId",
									"minPrice",
									"maxPrice",
									...specOptions.map((o) => SPEC_PARAM + o.key),
								]) {
									const value = String(data.get(key) ?? "");
									if (value) next.set(key, value);
									else next.delete(key);
								}
								setError("");
								setOpen(false);
								go(next);
							}}
						>
							{categories.length > 0 && (
								<fieldset>
									<legend>
										<h3>Loại sản phẩm</h3>
									</legend>
									{categories.length > 8 && (
										<label className="dd-search">
											<Icon name="search" />
											<input
												type="search"
												className="inp"
												placeholder="Tìm loại sản phẩm"
												aria-label="Tìm loại sản phẩm"
												value={catQuery}
												onChange={(e) => setCatQuery(e.target.value)}
											/>
										</label>
									)}
									<div className="chips wrap">
										{[
											{ id: "", name: "Tất cả", sub: false },
											// The CRM's tree: each parent, then its sub-categories (marked).
											...categoryTree(categories).flatMap((c) => [
												{ ...c, sub: false },
												...c.children.map((x) => ({ ...x, sub: true })),
											]),
										].map((c) => (
											<label
												className={"chip" + (c.sub ? " sub" : "")}
												key={c.id}
												hidden={
													!!catQuery &&
													!!c.id &&
													!c.name
														.toLocaleLowerCase("vi")
														.includes(catQuery.trim().toLocaleLowerCase("vi"))
												}
											>
												<input
													type="radio"
													className="sr-only"
													name="categoryId"
													value={c.id}
													defaultChecked={(filters.categoryId ?? "") === c.id}
												/>
												{c.name}
											</label>
										))}
									</div>
								</fieldset>
							)}
							{specOptions.map((o) => (
								<fieldset key={o.key}>
									<legend>
										<h3>{o.name}</h3>
									</legend>
									<div className="chips wrap">
										{[{ key: "", value: "Tất cả" }, ...o.values].map((v) => (
											<label className="chip" key={v.key}>
												<input
													type="radio"
													className="sr-only"
													name={SPEC_PARAM + o.key}
													value={v.key}
													defaultChecked={
														(filters.specs?.[o.key] ?? "") === v.key
													}
												/>
												{v.value}
											</label>
										))}
									</div>
								</fieldset>
							))}
							<h3>Khoảng giá</h3>
							<div className="two">
								<label className="fld2">
									<span>Giá từ</span>
									<input
										className="inp"
										type="number"
										name="minPrice"
										placeholder="Ví dụ: 200000"
										min="0"
										step="1000"
										inputMode="numeric"
										defaultValue={filters.minPrice}
									/>
								</label>
								<label className="fld2">
									<span>Giá đến</span>
									<input
										className="inp"
										type="number"
										name="maxPrice"
										placeholder="Ví dụ: 500000"
										min="0"
										step="1000"
										inputMode="numeric"
										defaultValue={filters.maxPrice}
									/>
								</label>
							</div>
							{error && (
								<em role="alert" className="ferr field-error">
									{error}
								</em>
							)}
						</form>
					</Dialog>
					<Dialog
						title="Sắp xếp"
						open={sortOpen}
						onOpenChange={(value) => {
							if (value)
								setSortAt(dropdownBelow(sortButton.current, 260, "right", 170));
							setSortOpen(value);
						}}
						className={sortAt ? "dd dd-list" : ""}
						style={sortAt}
						trigger={
							<button
								ref={sortButton}
								type="button"
								className="toolchip"
								aria-label={`Sắp xếp: ${sortOptions.find(([v]) => v === sort)?.[1] ?? "Mới nhất"}`}
							>
								{sortOptions.find(([v]) => v === sort)?.[1] ?? "Sắp xếp"}{" "}
								<Icon name="down" />
							</button>
						}
					>
						<div className="radios" role="listbox" aria-label="Sắp xếp">
							{sortOptions.map(([value, text]) => (
								<button
									type="button"
									role="option"
									className={"radio2" + (sort === value ? " on" : "")}
									aria-selected={sort === value}
									key={value}
									onClick={() => {
										setSortOpen(false);
										change("sort", value === "newest" ? "" : value);
									}}
								>
									<span>
										<b>{text}</b>
									</span>
									{sort === value && <Icon name="check" />}
								</button>
							))}
						</div>
					</Dialog>
				</div>
			</div>
			{active.length + activeSpecs.length > 0 && (
				<div className="afs filter-chips">
					{activeSpecs.map((s) => (
						<button
							type="button"
							key={s.param + s.value}
							className="af"
							onClick={() =>
								change(
									s.param,
									filterValues(filters.specs?.[s.key])
										.filter((v) => v !== s.value)
										.join(","),
								)
							}
							aria-label={"Bỏ lọc " + s.label}
						>
							{s.label} <Icon name="x" />
						</button>
					))}
					{active.map((k) => (
						<button
							type="button"
							key={k}
							className="af"
							onClick={() => change(k, "")}
							aria-label={"Bỏ lọc " + label(k)}
						>
							{label(k)} <Icon name="x" />
						</button>
					))}
					<button
						type="button"
						className="lnk"
						onClick={() => {
							const next = new URLSearchParams(query.toString());
							for (const k of [...active, ...activeSpecs.map((s) => s.param)])
								next.delete(k);
							go(next);
						}}
					>
						Bỏ bộ lọc
					</button>
				</div>
			)}
		</div>
	);
}
