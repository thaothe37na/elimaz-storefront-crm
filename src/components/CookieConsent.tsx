"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { isPaymentPath } from "../features/checkout/payment-path";
import {
	CONSENT_KEY,
	type Consent,
	consentAsked,
	readConsent,
	saveConsent,
	startAnalytics,
	trackPageView,
} from "../features/analytics/track";

/**
 * Cookie bar for the measuring tools (only when one is configured). Nothing is measured before "Chấp nhận tất cả" (copy approved 2026-10-24); the
 * choice is kept in this browser and can be changed from the footer ("Cài đặt cookie").
 */
export function CookieConsent(props: { enabled: boolean }) {
	const path = usePathname();
	// A payment link's address is a secret: nothing that reports addresses runs on that page.
	const enabled = props.enabled && !isPaymentPath(path);
	const [choice, setChoice] = useState<Consent | null | "unknown">("unknown");
	useEffect(() => {
		if (enabled && choice === "granted") trackPageView(path);
	}, [enabled, choice, path]);
	useEffect(() => {
		if (!enabled) return;
		const sync = () => {
			const c = consentAsked() ? readConsent() : "granted";
			setChoice(c);
			if (c === "granted") startAnalytics();
		};
		sync();
		window.addEventListener("elimaz-consent", sync);
		return () => window.removeEventListener("elimaz-consent", sync);
	}, [enabled]);
	if (!enabled || choice !== null) return null;
	return (
		<section className="cookie-bar" aria-labelledby="cookie-bar-title">
			<h2 id="cookie-bar-title">ELIMAZ sử dụng cookie</h2>
			<p>
				Chúng tôi dùng cookie cần thiết để trang web và giỏ hàng hoạt động, và
				cookie đo lường, quảng cáo để hiểu cách bạn sử dụng trang và đo hiệu quả
				quảng cáo, từ đó cải thiện trải nghiệm mua sắm. Bạn có thể thay đổi lựa
				chọn bất cứ lúc nào ở cuối trang.{" "}
				<Link href="/thong-tin/bao-mat" className="text-link">
					Chính sách cookie
				</Link>
			</p>
			<div className="cookie-actions">
				<button
					type="button"
					className="button secondary"
					onClick={() => saveConsent("denied")}
				>
					Chỉ cookie cần thiết
				</button>
				<button
					type="button"
					className="button"
					onClick={() => saveConsent("granted")}
				>
					Chấp nhận tất cả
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
		setShown(
			root.consent !== "off" && !!(root.ga || root.clarity || root.meta),
		);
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
