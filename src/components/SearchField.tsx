"use client";
import { rememberSearch } from "../features/search/recent";
import { ArrowRight, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type RefObject, useRef, useState } from "react";

/** Approved searchbar: icon · input · submit arrow, plus a clear button once text exists (u-search-input). */
export function SearchField({
	label,
	value,
	onValueChange,
	inputRef,
	submitLabel = "Tìm kiếm",
	className = "",
	placeholder = "Tìm sản phẩm, mã sản phẩm…",
}: {
	label: string;
	value: string;
	onValueChange: (value: string) => void;
	inputRef?: RefObject<HTMLInputElement | null>;
	submitLabel?: string;
	className?: string;
	placeholder?: string;
}) {
	const own = useRef<HTMLInputElement>(null);
	const ref = inputRef ?? own;
	return (
		<div className={`search-field ${className}`}>
			<div className="searchbar">
				<Search aria-hidden="true" />
				<input
					ref={ref}
					type="search"
					name="q"
					aria-label={label}
					placeholder={placeholder}
					value={value}
					maxLength={100}
					autoComplete="off"
					enterKeyHint="search"
					onChange={(e) => onValueChange(e.target.value)}
				/>
				<button type="submit" className="icon-button" aria-label={submitLabel}>
					<ArrowRight aria-hidden="true" />
				</button>
			</div>
			{value && (
				<button
					type="button"
					className="icon-button search-clear"
					aria-label="Xóa từ khóa"
					onClick={() => {
						onValueChange("");
						ref.current?.focus();
					}}
				>
					<X aria-hidden="true" />
				</button>
			)}
		</div>
	);
}

/** Standalone GET search form (home, search results page). */
export function SearchForm({
	label,
	initial = "",
	className = "",
}: {
	label: string;
	initial?: string;
	className?: string;
}) {
	const [value, setValue] = useState(initial);
	const router = useRouter();
	return (
		<form
			action="/tim-kiem"
			role="search"
			aria-label={label}
			className={className}
			onSubmit={(e) => {
				e.preventDefault();
				const q = value.trim();
				if (!q) return;
				rememberSearch(q);
				router.push(`/tim-kiem?q=${encodeURIComponent(q)}`);
			}}
		>
			<SearchField label={label} value={value} onValueChange={setValue} />
		</form>
	);
}
