"use client";
import { useState } from "react";
import { countMatches, type FacetRow } from "../features/catalog/facets";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel } from "../features/catalog/swatch";
import { Dialog } from "./Dialog";
import { ColorThumb } from "./lab/ColorThumb";
import { Icon } from "./lab/Icon";

type Kind = "size" | "color";
/**
 * Size / Màu sắc chips above the grid (approved 2026-10-24, after the SHEIN review): one tap opens the choice —
 * a bottom sheet below 1000px, a panel under the chip from 1000px (as live, owner 04/11). Several values per chip; every option
 * shows how many models are in stock with it, and the button says exactly how many products the choice will show.
 */
export function QuickFilters({
	facets,
	sizes,
	colors,
	onApply,
	colorImages = {},
}: {
	facets: FacetRow[];
	sizes: string[];
	colors: string[];
	onApply: (sizes: string[], colors: string[]) => void;
	colorImages?: Record<string, string>;
}) {
	const [open, setOpen] = useState<Kind | null>(null),
		[draft, setDraft] = useState<string[]>([]),
		[anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
	const pairs = facets.flat().map((p) => p.split("|") as [string, string]);
	const sizeOptions = sortSizes(new Set(pairs.map(([, s]) => s)));
	const colorOptions = [...new Set(pairs.map(([c]) => c))].sort(
		(a, b) => countMatches(facets, [], [b]) - countMatches(facets, [], [a]),
	);
	if (!facets.length || (sizeOptions.length < 2 && colorOptions.length < 2))
		return null;

	function show(kind: Kind, button: HTMLElement) {
		setDraft(kind === "size" ? sizes : colors);
		// As on the live site (owner 04/11): from 1000px the choice opens in a panel under the chip; below, a sheet.
		const rect = button.getBoundingClientRect();
		setAnchor(
			matchMedia("(min-width:1000px)").matches
				? { top: rect.bottom + 8, left: Math.min(rect.left, innerWidth - 400) }
				: null,
		);
		setOpen(kind);
	}
	const toggle = (v: string) =>
		setDraft((d) => (d.includes(v) ? d.filter((x) => x !== v) : [...d, v]));
	const nextSizes = open === "size" ? draft : sizes,
		nextColors = open === "color" ? draft : colors,
		total = countMatches(facets, nextSizes, nextColors);
	const chip = (kind: Kind, label: string, chosen: string[]) => (
		<span className={"qf" + (chosen.length ? " on" : "")}>
			<button
				type="button"
				aria-haspopup="dialog"
				aria-expanded={open === kind}
				onClick={(e) => show(kind, e.currentTarget)}
			>
				{chosen.length
					? `${label}: ${chosen.map((v) => (kind === "color" ? colorLabel(v) : v)).join(", ")}`
					: label}{" "}
				<Icon name="down" />
			</button>
			{chosen.length > 0 && (
				<button
					type="button"
					className="qx"
					aria-label={"Bỏ lọc " + (kind === "size" ? "size" : "màu")}
					onClick={() =>
						kind === "size" ? onApply([], colors) : onApply(sizes, [])
					}
				>
					<Icon name="x" />
				</button>
			)}
		</span>
	);
	// Lab quick filter (qf): a chip per kind on the filter bar; the choice opens in a sheet with the count of models
	// for each value and a button that says how many products the choice shows.
	return (
		<>
			<div className="qfs quick-filters">
				{sizeOptions.length > 1 && chip("size", "Size", sizes)}
				{colorOptions.length > 1 && chip("color", "Màu sắc", colors)}
				{(sizes.length > 0 || colors.length > 0) && (
					<button type="button" className="lnk" onClick={() => onApply([], [])}>
						Xóa lọc
					</button>
				)}
			</div>
			<Dialog
				title={open === "size" ? "Size" : "Màu sắc"}
				open={open !== null}
				onOpenChange={(v) => !v && setOpen(null)}
				className={"dialog-filter" + (anchor ? " filter-anchored" : "")}
				// Under the chip, never past the bottom of the window (the panel scrolls inside).
				style={
					anchor
						? {
								top: anchor.top,
								left: anchor.left,
								maxHeight: `calc(100dvh - ${anchor.top + 16}px)`,
							}
						: undefined
				}
				footer={
					<>
						<button
							type="button"
							className="btn btn-line"
							onClick={() => setDraft([])}
						>
							Bỏ chọn
						</button>
						<button
							type="button"
							className="btn btn-dark"
							disabled={total === 0}
							onClick={() => {
								const kind = open;
								setOpen(null);
								if (kind === "size") onApply(draft, colors);
								else onApply(sizes, draft);
							}}
						>
							{/* 07/11 audit G2-09: with nothing chosen the count of in-stock models (69) disagreed with the list (76). */}
							{nextSizes.length + nextColors.length === 0
								? "Xem tất cả"
								: total === 0
									? "Không có mẫu phù hợp"
									: `Xem ${total} sản phẩm`}
						</button>
					</>
				}
			>
				<div className="opts">
					{(open === "size" ? sizeOptions : colorOptions).map((v) => {
						const n =
							open === "size"
								? countMatches(facets, [v], colors)
								: countMatches(facets, sizes, [v]);
						const on = draft.includes(v);
						return (
							<button
								type="button"
								key={v}
								className={"optb" + (open === "color" ? " col" : "")}
								aria-pressed={on}
								disabled={!n && !on}
								aria-label={`${open === "size" ? "Size " + v : colorLabel(v)}, ${n} mẫu`}
								onClick={() => toggle(v)}
							>
								{open === "color" && (
									<ColorThumb color={v} src={colorImages[v]} />
								)}
								<b>{open === "color" ? colorLabel(v) : v}</b>
								<small>{n} mẫu</small>
							</button>
						);
					})}
				</div>
				<p className="muted sm">
					{open === "size"
						? "Số dưới mỗi size là số mẫu còn size đó."
						: "Số dưới mỗi màu là số mẫu còn màu đó."}
				</p>
			</Dialog>
		</>
	);
}
