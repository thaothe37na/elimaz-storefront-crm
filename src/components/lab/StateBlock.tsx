import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The lab's state block (empty, error, done): icon, title, one line, actions. */
export function StateBlock({
	icon,
	title,
	text,
	children,
	role,
	className = "",
	level = 2,
}: {
	icon: IconName;
	title: ReactNode;
	text?: ReactNode;
	children?: ReactNode;
	role?: "status" | "alert";
	className?: string;
	/** 1 when the block is the page itself (an empty cart or checkout). */
	level?: 1 | 2;
}) {
	const Heading = level === 1 ? "h1" : "h2";
	return (
		<div className={"fstate " + className} role={role}>
			<span className="fstate-i">
				<Icon name={icon} />
			</span>
			<Heading className="h-disp">{title}</Heading>
			{text && <p>{text}</p>}
			{children && <div className="fstate-a">{children}</div>}
		</div>
	);
}
