"use client";
import { useState } from "react";
import { dayOf, orderState } from "../../features/affiliate/portal";
import { money } from "../../features/format/money";
import { CtvChip } from "./CtvShell";

export type CtvOrder = {
	id: string;
	orderCodeMasked: string;
	createdAt: string;
	state: string;
	reason?: string;
	approveAfter?: string;
	eligibleAmount: number;
	commission: number;
};

/** The CTV's orders; the filter offers only the states the list has. */
export function CtvOrders({ orders }: { orders: CtvOrder[] }) {
	const [only, setOnly] = useState("");
	const rows = orders.map((o) => ({ ...o, ...orderState(o) }));
	const labels = [...new Set(rows.map((o) => o.label))];
	const shown = rows.filter((o) => !only || o.label === only);
	return (
		<>
			{labels.length > 1 && (
				<div className="chips" role="group" aria-label="Lọc theo trạng thái">
					{["", ...labels].map((label) => (
						<button
							type="button"
							className="chip"
							key={label}
							aria-pressed={only === label}
							onClick={() => setOnly(label)}
						>
							{label || "Tất cả"}
						</button>
					))}
				</div>
			)}
			<ul className="ctv-list">
				{shown.map((o) => (
					<li
						key={o.id}
						className={o.tone === "mute" ? "ctv-off" : undefined}
						data-testid="ctv-order"
					>
						<div className="ctv-row">
							<b>{o.orderCodeMasked}</b>
							<CtvChip tone={o.tone}>{o.label}</CtvChip>
						</div>
						<small>
							{dayOf(o.createdAt)}
							{o.note && ` · ${o.note}`}
						</small>
						{o.tone !== "mute" && (
							<dl className="ctv-kv">
								<div>
									<dt>Tiền đủ điều kiện</dt>
									<dd>{money(o.eligibleAmount)}</dd>
								</div>
								<div>
									<dt>Hoa hồng</dt>
									<dd>{money(o.commission)}</dd>
								</div>
							</dl>
						)}
					</li>
				))}
			</ul>
		</>
	);
}
