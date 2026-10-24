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
				{/* Round Zalo mark drawn as SVG (the app icon is a square): blue disc, white chat bubble, "Zalo". */}
				<svg viewBox="0 0 48 48" aria-hidden="true">
					<circle cx="24" cy="24" r="24" fill="#0068ff" />
					<path
						fill="#fff"
						d="M24 11.5c8.6 0 15 5.1 15 11.5S32.6 34.5 24 34.5c-1.9 0-3.7-.25-5.4-.7L13 36.5l1.4-4.9C11 29.5 9 26.4 9 23c0-6.4 6.4-11.5 15-11.5z"
					/>
					<text
						x="24"
						y="26.7"
						textAnchor="middle"
						fill="#0068ff"
						fontFamily="Helvetica Neue, Arial, sans-serif"
						fontSize="10.5"
						fontWeight="700"
					>
						Zalo
					</text>
				</svg>
				<span className="contact-label" aria-hidden="true">
					Chat Zalo
				</span>
			</a>
		</nav>
	);
}
