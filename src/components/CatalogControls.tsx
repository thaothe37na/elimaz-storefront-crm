"use client";
import { Check, ListFilter } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import type { CatalogFilter } from "../features/catalog/filters";
import { sortSizes } from "../features/catalog/sizes";
import type { Category } from "../features/commerce/contracts";
import {
	type AttributeKey,
	attributeLabels,
} from "../features/content/products";
import { Dialog } from "./Dialog";

const sortOptions = [
	["newest", "Mới nhất"],
	["price-asc", "Giá tăng dần"],
	["price-desc", "Giá giảm dần"],
] as const;
export function CatalogControls({
	filters,
	colors,
	sizes,
	total,
	categories = [],
	attributeOptions = {},
	attributes = {},
}: {
	filters: CatalogFilter;
	colors: string[];
	sizes: string[];
	total: number;
	categories?: Category[];
	attributeOptions?: Partial<Record<AttributeKey, string[]>>;
	attributes?: Partial<Record<AttributeKey, string>>;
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
	const active = (
		["variantSize", "color", "minPrice", "maxPrice"] as const
	).filter((k) => filters[k] !== undefined);
	const activeAttributes = (Object.keys(attributes) as AttributeKey[]).filter(
		(k) => attributes[k],
	);
	const label = (k: (typeof active)[number]) =>
		k === "variantSize"
			? "Size " + filters.variantSize
			: k === "minPrice"
				? "Từ " + Number(filters.minPrice).toLocaleString("vi-VN") + "đ"
				: k === "maxPrice"
					? "Đến " + Number(filters.maxPrice).toLocaleString("vi-VN") + "đ"
					: String(filters.color);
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
	const orderedSizes = sortSizes(sizes);
	const sort = filters.sort ?? "newest";
	return (
		<>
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
								"variantSize",
								"color",
								"minPrice",
								"maxPrice",
								...Object.keys(attributeLabels),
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
									{[{ id: "", name: "Tất cả" }, ...categories].map((c) => (
										<label className="chip" key={c.id}>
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
						<fieldset>
							<legend>Kích cỡ</legend>
							<div className="filter-chips-group">
								{orderedSizes.map((s) => (
									<label className="chip" key={s}>
										<input
											type="radio"
											name="variantSize"
											value={s}
											defaultChecked={filters.variantSize === s}
										/>
										{s}
									</label>
								))}
							</div>
						</fieldset>
						<label className="form-field">
							Màu sắc
							<select name="color" defaultValue={filters.color ?? ""}>
								<option value="">Tất cả màu sắc</option>
								{colors.map((c) => (
									<option key={c} value={c}>
										{c}
									</option>
								))}
							</select>
						</label>
						{(Object.keys(attributeOptions) as AttributeKey[]).map((key) => (
							<fieldset key={key}>
								<legend>{attributeLabels[key]}</legend>
								<div className="filter-chips-group">
									{["", ...(attributeOptions[key] ?? [])].map((v) => (
										<label className="chip" key={v}>
											<input
												type="radio"
												name={key}
												value={v}
												defaultChecked={(attributes[key] ?? "") === v}
											/>
											{v || "Tất cả"}
										</label>
									))}
								</div>
							</fieldset>
						))}
						{!attributeOptions.material && (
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
									for (const k of [
										"variantSize",
										"color",
										"minPrice",
										"maxPrice",
									])
										next.delete(k);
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
			{active.length + activeAttributes.length > 0 && (
				<div className="filter-chips">
					{activeAttributes.map((k) => (
						<button
							type="button"
							key={k}
							onClick={() => change(k, "")}
							aria-label={"Bỏ lọc " + attributes[k]}
						>
							{attributes[k]}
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
							for (const k of [...active, ...activeAttributes]) next.delete(k);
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
