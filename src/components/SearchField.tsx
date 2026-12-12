"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { rememberSearch } from "../features/search/recent";
import { Icon } from "./lab/Icon";

/** Search form on the results page (lab "Thanh lịch tối giản" sform): a big outlined field and "Tìm". */
export function SearchForm({
	label,
	initial = "",
}: {
	label: string;
	initial?: string;
}) {
	const [value, setValue] = useState(initial);
	const router = useRouter();
	return (
		<form
			action="/tim-kiem"
			role="search"
			aria-label={label}
			className="sform"
			onSubmit={(e) => {
				e.preventDefault();
				const q = value.trim();
				if (!q) return;
				rememberSearch(q);
				router.push(`/tim-kiem?q=${encodeURIComponent(q)}`);
			}}
		>
			<label className="srch-field big">
				<Icon name="search" />
				<input
					type="search"
					name="q"
					aria-label={label}
					placeholder="Tìm sơ mi, set bộ, đầm…"
					value={value}
					maxLength={100}
					autoComplete="off"
					enterKeyHint="search"
					onChange={(e) => setValue(e.target.value)}
				/>
			</label>
			<button className="btn btn-dark" type="submit">
				Tìm
			</button>
		</form>
	);
}
