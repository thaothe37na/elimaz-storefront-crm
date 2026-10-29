"use client";
import { categoryTree } from "../features/catalog/category-tree";
import { Check, ListFilter } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import type { FacetRow } from "../features/catalog/facets";
import {
	type CatalogFilter,
	filterValues,
	SPEC_PARAM,
} from "../features/catalog/filters";
import type { SpecOption } from "../features/catalog/specs";
import type { Category } from "../features/commerce/contracts";
import { Dialog } from "./Dialog";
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
}: {
	filters: CatalogFilter;
	total: number;
	/** In-stock colour/size pairs per product of this category/search, for the Size / Màu chips. */
	facets?: FacetRow[];
	categories?: Category[];
	/** Attribute choices from Nhanh (Chất liệu, Kiểu cổ…): one choice per attribute in the dialog. */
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
	// Size and colour live in the chips above the grid; the dialog keeps category, attributes and price.
	const active = (["minPrice", "maxPrice"] as const).filter(
		(k) => filters[k] !== undefined,
	);
	// Chosen attribute values, named as Nhanh names them (a value no longer offered shows its URL key).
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
		startTransition(() => router.push(path + (search ? "?" + search : "")));
	}
	function change(key: string, value: string) {
		const next = new URLSearchParams(query.toString());
		if (value) next.set(key, value);
		else next.delete(key);
		go(next);
	}
	const sort = filters.sort ?? "newest";
	return (
		<>
			<QuickFilters
				facets={facets}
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
			<div className="catalog-toolbar" aria-busy={pending || undefined}>
				<span>{total} sản phẩm</span>
				<Dialog
					title="Bộ lọc"
					open={open}
					onOpenChange={(value) => {
						setOpen(value);
						setError("");
					}}
					trigger={
						<button
							type="button"
							className="catalog-tool"
							aria-label="Lọc sản phẩm"
						>
							<ListFilter aria-hidden="true" />
							Bộ lọc
						</button>
					}
				>
					<form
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
								<legend>Loại sản phẩm</legend>
								<div className="filter-chips-group">
									{[
										{ id: "", name: "Tất cả", sub: false },
										// Nhanh's tree: each parent, then its sub-categories (marked).
										...categoryTree(categories).flatMap((c) => [
											{ ...c, sub: false },
											...c.children.map((x) => ({ ...x, sub: true })),
										]),
									].map((c) => (
										<label
											className={"chip" + (c.sub ? " is-sub" : "")}
											key={c.id}
										>
											<input
												type="radio"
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
								<legend>{o.name}</legend>
								<div className="filter-chips-group">
									{[{ key: "", value: "Tất cả" }, ...o.values].map((v) => (
										<label className="chip" key={v.key}>
											<input
												type="radio"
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
						{!specOptions.length && (
							<div className="filter-note">
								<strong>Chất liệu</strong>
								<p>
									Thông tin theo mẫu đang được bổ sung. Bạn có thể hỏi ELIMAZ
									trước khi chọn.
								</p>
							</div>
						)}
						<div className="filter-price">
							<label className="form-field">
								Giá từ
								<input
									type="number"
									name="minPrice"
									placeholder="Ví dụ: 200000"
									min="0"
									step="1000"
									inputMode="numeric"
									defaultValue={filters.minPrice}
								/>
							</label>
							<label className="form-field">
								Giá đến
								<input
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
							<p role="alert" className="field-error">
								{error}
							</p>
						)}
						<div className="dialog-actions">
							<button
								type="button"
								className="button secondary"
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
							<button className="button" type="submit">
								Xem kết quả
							</button>
						</div>
					</form>
				</Dialog>
				<Dialog
					title="Sắp xếp"
					open={sortOpen}
					onOpenChange={setSortOpen}
					trigger={
						<button type="button" className="catalog-tool" aria-label="Sắp xếp">
							Sắp xếp
						</button>
					}
				>
					<div className="choice-list" role="listbox" aria-label="Sắp xếp">
						{sortOptions.map(([value, text]) => (
							<button
								type="button"
								role="option"
								aria-selected={sort === value}
								key={value}
								onClick={() => {
									setSortOpen(false);
									change("sort", value === "newest" ? "" : value);
								}}
							>
								{text}
								{sort === value && <Check aria-hidden="true" />}
							</button>
						))}
					</div>
				</Dialog>
			</div>
			{active.length + activeSpecs.length > 0 && (
				<div className="filter-chips">
					{activeSpecs.map((s) => (
						<button
							type="button"
							key={s.param + s.value}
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
							{s.label}
						</button>
					))}
					{active.map((k) => (
						<button
							type="button"
							key={k}
							onClick={() => change(k, "")}
							aria-label={"Bỏ lọc " + label(k)}
						>
							{label(k)}
						</button>
					))}
					<button
						type="button"
						className="text-link"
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
		</>
	);
}
