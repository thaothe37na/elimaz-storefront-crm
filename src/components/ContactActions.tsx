"use client";
import { Phone } from "lucide-react";
import { usePathname } from "next/navigation";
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
				href="https://zalo.me/0868009696"
				target="_blank"
				rel="noopener noreferrer"
				aria-label="Zalo ELIMAZ"
			>
				<img src="/media/contact/zalo.webp" alt="" width={32} height={32} />
				<span className="contact-label" aria-hidden="true">
					Chat Zalo
				</span>
			</a>
			<a href="tel:0868009696" className="hotline" aria-label="Gọi ELIMAZ">
				<Phone aria-hidden="true" />
				<span className="contact-label" aria-hidden="true">
					0868 009 696
				</span>
			</a>
		</nav>
	);
}
