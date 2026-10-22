"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useRef } from "react";
/** Horizontal product rail: native swipe on touch, arrow buttons on desktop. */
export function DraftRail({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	const track = useRef<HTMLDivElement>(null);
	const move = (dir: 1 | -1) =>
		track.current?.scrollBy({
			left: dir * track.current.clientWidth * 0.8,
			behavior: "smooth",
		});
	return (
		<div className="dh-rail">
			<div
				className="dh-rail-track"
				ref={track}
				role="region"
				aria-label={label}
				tabIndex={0}
			>
				{children}
			</div>
			<button
				type="button"
				className="dh-rail-btn prev"
				aria-label="Xem sản phẩm trước"
				onClick={() => move(-1)}
			>
				<ChevronLeft aria-hidden="true" />
			</button>
			<button
				type="button"
				className="dh-rail-btn next"
				aria-label="Xem sản phẩm tiếp theo"
				onClick={() => move(1)}
			>
				<ChevronRight aria-hidden="true" />
			</button>
		</div>
	);
}
