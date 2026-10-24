"use client";
import * as Primitive from "@radix-ui/react-dialog";
import { ChevronDown, X } from "lucide-react";
import { useRef, useState } from "react";
import { countMatches, type FacetRow } from "../features/catalog/facets";
import { sortSizes } from "../features/catalog/sizes";
import { colorLabel, swatchStyle } from "../features/catalog/swatch";

type Kind = "size" | "color";
/**
 * Size / Màu sắc chips above the grid (approved 2026-10-24, after the SHEIN review): one tap opens the choice —
 * a bottom sheet on phones, a panel under the chip from 1000px. Several values per chip; every option shows how
 * many models are in stock with it, and the button says exactly how many products the choice will show.
 */
export function QuickFilters({
	facets,
	sizes,
	colors,
	onApply,
}: {
	facets: FacetRow[];
	sizes: string[];
	colors: string[];
	onApply: (sizes: string[], colors: string[]) => void;
}) {
	const [open, setOpen] = useState<Kind | null>(null),
		[draft, setDraft] = useState<string[]>([]),
		[anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
	const chips = useRef<HTMLDivElement>(null);
	const pairs = facets.flat().map((p) => p.split("|") as [string, string]);
	const sizeOptions = sortSizes(new Set(pairs.map(([, s]) => s)));
	const colorOptions = [...new Set(pairs.map(([c]) => c))].sort(
		(a, b) => countMatches(facets, [], [b]) - countMatches(facets, [], [a]),
	);
	if (!facets.length || (sizeOptions.length < 2 && colorOptions.length < 2))
		return null;

	function show(kind: Kind, button: HTMLElement) {
		setDraft(kind === "size" ? sizes : colors);
		const rect = button.getBoundingClientRect();
		setAnchor(
			matchMedia("(min-width:1000px)").matches
				? {
						top: rect.bottom + 8,
						left: Math.min(rect.left, innerWidth - 400),
					}
				: null,
		);
		setOpen(kind);
	}
	const toggle = (v: string) =>
		setDraft((d) => (d.includes(v) ? d.filter((x) => x !== v) : [...d, v]));
	const nextSizes = open === "size" ? draft : sizes,
		nextColors = open === "color" ? draft : colors,
		total = countMatches(facets, nextSizes, nextColors);
	const chip = (kind: Kind, label: string, chosen: string[]) =>
		chosen.length ? (
			<span className="qf-chip is-on">
				<button
					type="button"
					aria-haspopup="dialog"
					onClick={(e) => show(kind, e.currentTarget)}
				>
					{label}:{" "}
					{chosen.map((v) => (kind === "color" ? colorLabel(v) : v)).join(", ")}
				</button>
				<button
					type="button"
					className="qf-clear-one"
					aria-label={"Bỏ lọc " + (kind === "size" ? "size" : "màu")}
					onClick={() =>
						kind === "size" ? onApply([], colors) : onApply(sizes, [])
					}
				>
					<X aria-hidden="true" />
				</button>
			</span>
		) : (
			<button
				type="button"
				className="qf-chip"
				aria-haspopup="dialog"
				aria-expanded={open === kind}
				onClick={(e) => show(kind, e.currentTarget)}
			>
				{label}
				<ChevronDown aria-hidden="true" />
			</button>
		);
	return (
		<>
			<div className="quick-filters" ref={chips}>
				{sizeOptions.length > 1 && chip("size", "Size", sizes)}
				{colorOptions.length > 1 && chip("color", "Màu sắc", colors)}
				{(sizes.length > 0 || colors.length > 0) && (
					<button
						type="button"
						className="text-link qf-reset"
						onClick={() => onApply([], [])}
					>
						Xóa lọc
					</button>
				)}
			</div>
			<Primitive.Root
				open={open !== null}
				onOpenChange={(v) => !v && setOpen(null)}
			>
				<Primitive.Portal>
					<Primitive.Overlay className="dialog-overlay quick-overlay" />
					<Primitive.Content
						className="dialog-content dialog-quick dialog-filter"
						aria-describedby={undefined}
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
					>
						<div className="dialog-header">
							<Primitive.Title className="dialog-title">
								{open === "size" ? "Size" : "Màu sắc"}
							</Primitive.Title>
							<Primitive.Close className="icon-button" aria-label="Đóng">
								<X aria-hidden="true" />
							</Primitive.Close>
						</div>
						<div className={open === "size" ? "qf-sizes" : "qf-colors"}>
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
										aria-pressed={on}
										disabled={!n && !on}
										aria-label={`${open === "size" ? "Size " + v : colorLabel(v)}, ${n} mẫu`}
										onClick={() => toggle(v)}
									>
										{open === "color" && (
											<span className="swatch-color" style={swatchStyle(v)} />
										)}
										{open === "color" ? colorLabel(v) : v}
										<small>{n}</small>
									</button>
								);
							})}
						</div>
						<p className="qf-hint">
							{open === "size"
								? "Số dưới mỗi size là số mẫu còn size đó."
								: "Số dưới mỗi màu là số mẫu còn màu đó."}
						</p>
						<div className="qf-actions">
							<button
								type="button"
								className="text-link"
								onClick={() => setDraft([])}
							>
								Bỏ chọn
							</button>
							<button
								type="button"
								className="button"
								disabled={total === 0}
								onClick={() => {
									const kind = open;
									setOpen(null);
									if (kind === "size") onApply(draft, colors);
									else onApply(sizes, draft);
								}}
							>
								{total === 0 ? "Không có mẫu phù hợp" : `Xem ${total} sản phẩm`}
							</button>
						</div>
					</Primitive.Content>
				</Primitive.Portal>
			</Primitive.Root>
		</>
	);
}
