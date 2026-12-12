import { Fragment } from "react";
import Link from "../SmartLink";

/** The lab's breadcrumbs: links up to the current page, which is plain text. */
export function Crumbs({ trail }: { trail: [string, string?][] }) {
	return (
		<nav className="crumbs breadcrumbs" aria-label="Đường dẫn">
			{trail.map(([name, href], i) => (
				<Fragment key={name + i}>
					{i > 0 && <span aria-hidden="true">/</span>}
					{href && i < trail.length - 1 ? (
						<Link href={href}>{name}</Link>
					) : (
						<span aria-current="page">{name}</span>
					)}
				</Fragment>
			))}
		</nav>
	);
}
