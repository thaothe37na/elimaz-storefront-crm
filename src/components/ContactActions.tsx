"use client";
import { usePathname } from "next/navigation";
import { support } from "../features/content/config";
export function ContactActions() {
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
				<img src="/media/contact/zalo.webp" alt="" width={48} height={48} />
				<span className="contact-label" aria-hidden="true">
					Chat Zalo
				</span>
			</a>
		</nav>
	);
}
