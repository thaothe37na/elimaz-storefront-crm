"use client";
import { usePathname } from "next/navigation";
import { support } from "../features/content/config";
import { Icon } from "./lab/Icon";

/**
 * The quiet round Zalo button of the lab "Thanh lịch tối giản" (chatfab). Hidden where the page has its own Zalo
 * link or a bottom bar: product (the buy bar has one), cart, checkout, account, order help and exchange.
 */
export function ContactActions() {
	const path = usePathname();
	if (
		path.startsWith("/dat-hang") ||
		path === "/gio-hang" ||
		path.startsWith("/tai-khoan") ||
		/^\/san-pham\/[^/]+/.test(path) ||
		path.endsWith("/ho-tro") ||
		path.endsWith("/doi-hang")
	)
		return null;
	return (
		<nav className="contact-actions" aria-label="Liên hệ ELIMAZ">
			<a
				className="chatfab cf2 contact-zalo"
				href={support.zalo}
				target="_blank"
				rel="noopener noreferrer"
				aria-label="Zalo ELIMAZ"
			>
				<Icon name="chat" />
				<span>Chat Zalo</span>
			</a>
		</nav>
	);
}
