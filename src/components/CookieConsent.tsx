"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
	CONSENT_KEY,
	type Consent,
	readConsent,
	saveConsent,
	startAnalytics,
} from "../features/analytics/track";

/**
 * Cookie bar for the measuring tools (only when one is configured). Nothing is measured before "Đồng ý"; the
 * choice is kept in this browser and can be changed from the footer ("Cài đặt cookie").
 */
export function CookieConsent({ enabled }: { enabled: boolean }) {
	const [choice, setChoice] = useState<Consent | null | "unknown">("unknown");
	useEffect(() => {
		if (!enabled) return;
		const sync = () => {
			const c = readConsent();
			setChoice(c);
			if (c === "granted") startAnalytics();
		};
		sync();
		window.addEventListener("elimaz-consent", sync);
		return () => window.removeEventListener("elimaz-consent", sync);
	}, [enabled]);
	if (!enabled || choice !== null) return null;
	return (
		<section className="cookie-bar" aria-label="Cookie đo lượt truy cập">
			<p>
				ELIMAZ dùng cookie đo lượt truy cập (Google Analytics, Microsoft
				Clarity) để cải thiện trang. Không thu thập tên, số điện thoại hay địa
				chỉ.{" "}
				<Link href="/thong-tin/bao-mat" className="text-link">
					Chi tiết
				</Link>
			</p>
			<div className="cookie-actions">
				<button
					type="button"
					className="button secondary"
					onClick={() => saveConsent("denied")}
				>
					Từ chối
				</button>
				<button
					type="button"
					className="button"
					onClick={() => saveConsent("granted")}
				>
					Đồng ý
				</button>
			</div>
		</section>
	);
}

/** Footer link that asks again; shown only when a measuring tool is configured. */
export function CookieSettingsLink() {
	const [shown, setShown] = useState(false);
	useEffect(() => {
		const root = document.documentElement.dataset;
		setShown(!!(root.ga || root.clarity));
	}, []);
	if (!shown) return null;
	return (
		<button
			type="button"
			className="footer-link-button"
			onClick={() => {
				try {
					localStorage.removeItem(CONSENT_KEY);
				} catch {
					/* Nothing stored. */
				}
				window.dispatchEvent(new Event("elimaz-consent"));
			}}
		>
			Cài đặt cookie
		</button>
	);
}
