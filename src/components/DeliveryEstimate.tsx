"use client";
import { type ReactNode, useEffect, useState } from "react";
import {
	deliveryRange,
	type DeliveryEstimate as Estimate,
} from "../features/catalog/delivery";
import { payLine } from "../features/content/config";
import { Icon } from "./lab/Icon";
import { money } from "./ProductCard";
import { useBankQr } from "./SupportContext";

/** The date range is worked out in the browser (today's date), so the server-rendered page never disagrees. */
export function useDeliveryRange(estimate: Estimate) {
	const [range, setRange] = useState("");
	useEffect(() => {
		setRange(estimate ? deliveryRange(estimate) : "");
	}, [estimate]);
	return range;
}

/**
 * Approved "Dự kiến nhận hàng" block (2026-10-24), merged with the old "Giao hàng" row: expected delivery dates
 * from the shop's real delivery times, the free-shipping threshold and cash on delivery; opens the shipping info.
 */
export function DeliveryEstimate({
	estimate,
	freeShipThreshold,
	onOpen,
}: {
	estimate: Estimate;
	freeShipThreshold?: number;
	onOpen: (trigger: HTMLElement) => void;
}) {
	const range = useDeliveryRange(estimate);
	const checks: ReactNode[] = [
		freeShipThreshold && `Miễn phí giao từ ${money(freeShipThreshold)}`,
		payLine(useBankQr()),
	].filter(Boolean);
	// Lab buy perks row: truck, the date range (or nationwide delivery), the checks, an arrow to the shipping info.
	return (
		<button
			type="button"
			className="delivery-estimate delivery-estimate-open"
			onClick={(e) => onOpen(e.currentTarget)}
		>
			<Icon name="truck" />
			<span>
				<b>
					{range ? (
						<>
							Dự kiến nhận hàng: <strong>{range}</strong>
						</>
					) : (
						"Giao hàng toàn quốc"
					)}
				</b>
				{/* Owner 06/11: each tick stays with its words and no "·" hangs at a line end. */}
				<small>
					{checks.map((c) => (
						<span key={String(c)} className="de-chk">
							<Icon name="check" />
							{c}
						</span>
					))}
				</small>
			</span>
			<Icon name="right" />
		</button>
	);
}
