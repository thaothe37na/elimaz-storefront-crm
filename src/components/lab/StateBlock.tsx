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
}: {
	icon: IconName;
	title: ReactNode;
	text?: ReactNode;
	children?: ReactNode;
	role?: "status" | "alert";
	className?: string;
}) {
	return (
		<div className={"fstate " + className} role={role}>
			<span className="fstate-i">
				<Icon name={icon} />
			</span>
			<h2 className="h-disp">{title}</h2>
			{text && <p>{text}</p>}
			{children && <div className="fstate-a">{children}</div>}
		</div>
	);
}
