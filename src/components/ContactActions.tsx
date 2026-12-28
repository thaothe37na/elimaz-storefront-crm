"use client";
import { usePathname } from "next/navigation";
import { useSupport } from "./SupportContext";
/** The live Zalo button, kept as it is on elimaz.com.vn (owner 04/11, list item 25: "trả về web thật"). */
export function ContactActions() {
	const support = useSupport();
	const path = usePathname();
	if (
		path.startsWith("/dat-hang") ||
		path === "/gio-hang" ||
		path.startsWith("/tai-khoan") ||
		path.endsWith("/ho-tro")
	)
		return null;
	return (
		<nav className="contact-actions" aria-label="Liên hệ ELIMAZ">
			<a
				className="contact-zalo"
				href={support.zalo}
				target="_blank"
				rel="noopener noreferrer"
				aria-label="Zalo ELIMAZ"
			>
				<img src="/media/contact/zalo.webp" alt="" width={42} height={42} />
				<span className="contact-label" aria-hidden="true">
					Chat Zalo
				</span>
			</a>
		</nav>
	);
}
