"use client";
import { useState } from "react";
import { faq, faqAnswer, faqRows } from "../features/content/config";
import { stripAccents } from "../features/text";
import { Icon } from "./lab/Icon";
import { useBankQr, useSupport } from "./SupportContext";

const normal = stripAccents;
/** FAQ: search across groups, otherwise one group per tab (approved-updates uFaq). */
export function FaqBrowser({
	initialGroup,
	freeShipThreshold,
}: {
	initialGroup?: string;
	freeShipThreshold?: number;
}) {
	const support = useSupport();
	const bankQr = useBankQr();
	const groups = Object.keys(faq);
	const [group, setGroup] = useState(
		initialGroup && groups.includes(initialGroup) ? initialGroup : groups[0],
	);
	const [query, setQuery] = useState("");
	const q = normal(query.trim());
	const shown = (q ? groups : [group])
		.map((name) => ({
			name,
			rows: faqRows(name, bankQr).flatMap(([h, raw]) => {
				const p = faqAnswer(raw, freeShipThreshold, support.hours);
				return p !== null && (!q || normal(`${h} ${p}`).includes(q))
					? [[h, p] as const]
					: [];
			}),
		}))
		.filter((x) => x.rows.length);
	return (
		<>
			<label className="srch-field big faq-search">
				<Icon name="search" />
				<input
					type="search"
					aria-label="Tìm câu hỏi thường gặp"
					// 07/11 audit G4-17: short enough for a phone ("…đổi sản ph" was cut).
					placeholder="Tìm câu hỏi: size, giao, đổi hàng…"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
			</label>
			<div className="chips tabbar" role="tablist" aria-label="Nhóm câu hỏi">
				{groups.map((name) => (
					<button
						type="button"
						role="tab"
						className="chip"
						key={name}
						aria-selected={!q && group === name}
						onClick={() => {
							setGroup(name);
							setQuery("");
						}}
					>
						{name}
					</button>
				))}
			</div>
			<div aria-live="polite">
				{shown.length ? (
					shown.map(({ name, rows }) => (
						<section className="faq-group" key={name}>
							<h2>{name}</h2>
							{rows.map(([h, p]) => (
								<details className="disc box" key={h}>
									<summary>{h}</summary>
									<div>
										<p>{p}</p>
									</div>
								</details>
							))}
						</section>
					))
				) : (
					<div className="fstate inline-state" role="status">
						<h3>Chưa tìm thấy câu hỏi phù hợp</h3>
						<p>
							Thử từ khóa ngắn hơn hoặc{" "}
							<a
								className="lnk"
								href={support.zalo}
								target="_blank"
								rel="noopener noreferrer"
							>
								nhắn Zalo ELIMAZ
							</a>
							.
						</p>
					</div>
				)}
			</div>
		</>
	);
}
