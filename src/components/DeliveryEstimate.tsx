"use client";
import { Check, ChevronRight, Truck } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
	deliveryRange,
	type DeliveryEstimate as Estimate,
} from "../features/catalog/delivery";
import { money } from "./ProductCard";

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
		"Thanh toán khi nhận hàng",
	].filter(Boolean);
	return (
		<div className="delivery-estimate">
			<button
				type="button"
				className="delivery-estimate-open"
				onClick={(e) => onOpen(e.currentTarget)}
			>
				<Truck aria-hidden="true" />
				<span className="delivery-estimate-main">
					{range ? (
						<>
							<b>Dự kiến nhận hàng:</b> <strong>{range}</strong>
							<small>Theo thời gian giao thực tế của các đơn gần đây</small>
						</>
					) : (
						<b>Giao hàng toàn quốc</b>
					)}
				</span>
				<ChevronRight aria-hidden="true" className="delivery-estimate-more" />
			</button>
			<ul>
				{checks.map((c) => (
					<li key={String(c)}>
						<Check aria-hidden="true" />
						{c}
					</li>
				))}
			</ul>
		</div>
	);
}
