"use client";
import { useEffect, useState } from "react";
import { isPaymentPath } from "../features/checkout/payment-path";
import { Icon } from "./lab/Icon";
import Link from "./SmartLink";
import { useSupport } from "./SupportContext";

/**
 * Approved 2026-10-24 (after the SHEIN review): from the cart onwards the page keeps only a way back, the wordmark
 * and "Thanh toán an toàn" — no search, menu, tab bar or full footer pulling the shopper elsewhere. The order result
 * page keeps the full chrome so she can shop on.
 */
export const focusedPath = (path: string) =>
	path === "/gio-hang" || path.startsWith("/dat-hang") || isPaymentPath(path);

const LAST_BROWSE = "elimaz-last-browse";
/** Remembers the last shopping page so the cart's back link returns there. */
export function rememberBrowse(path: string) {
	if (focusedPath(path) || path.startsWith("/ket-qua-dat-hang")) return;
	try {
		sessionStorage.setItem(LAST_BROWSE, path + location.search);
	} catch {
		/* private mode: the link falls back to all products */
	}
}

export function FocusedHeader({
	checkout,
	flash = false,
}: {
	checkout: boolean;
	/** The flash sale hold page (Task 217, behaviour 4): back to the product, not to the cart. */
	flash?: boolean;
}) {
	const [back, setBack] = useState("/san-pham");
	useEffect(() => {
		try {
			const last = sessionStorage.getItem(LAST_BROWSE);
			if (last?.startsWith("/")) setBack(last);
		} catch {
			/* keep /san-pham */
		}
	}, []);
	// Lab "Thanh lịch tối giản" focused header (fhead): back link, wordmark, "Thanh toán an toàn".
	return (
		<header className="hdr fhdr focus-header">
			<div className="hdr-row">
				<div className="left">
					<Link
						className="back focus-back"
						href={flash ? back : checkout ? "/gio-hang" : back}
					>
						<Icon name="back" />
						<span className="lg">
							{flash
								? "Quay lại sản phẩm"
								: checkout
									? "Quay lại giỏ hàng"
									: "Tiếp tục mua sắm"}
						</span>
						<span className="sm">
							{flash ? "Sản phẩm" : checkout ? "Giỏ hàng" : "Mua tiếp"}
						</span>
					</Link>
				</div>
				<Link className="logo" href="/" aria-label="ELIMAZ — Trang chủ">
					ELIMAZ
				</Link>
				<div className="right">
					<span className="lock">
						<Icon name="lock" />
						<span className="lg" aria-hidden="true">
							Thanh toán an toàn
						</span>
						<span className="sr-only">Thanh toán an toàn</span>
					</span>
				</div>
			</div>
		</header>
	);
}

export function FocusedFooter() {
	const support = useSupport();
	return (
		<footer className="ffoot-f focus-footer">
			<span>
				<Icon name="shield" /> Kiểm tra hàng khi nhận
			</span>
			<span>
				<Icon name="swap" /> Đổi size trong 7 ngày
			</span>
			<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>
			<Link href="/thong-tin/dieu-khoan">Điều khoản sử dụng</Link>
			<a href={support.zalo} target="_blank" rel="noopener noreferrer">
				Cần hỗ trợ? Chat Zalo ELIMAZ
			</a>
		</footer>
	);
}
