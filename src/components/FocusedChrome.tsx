"use client";
import { ChevronLeft, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";
import { support } from "../features/content/config";
import { BrandLogo } from "./BrandLogo";
import Link from "./SmartLink";

/**
 * Approved 2026-10-24 (after the SHEIN review): from the cart onwards the page keeps only a way back, the wordmark
 * and "Thanh toán an toàn" — no search, menu, tab bar or full footer pulling the shopper elsewhere. The order result
 * page keeps the full chrome so she can shop on.
 */
export const focusedPath = (path: string) =>
	path === "/gio-hang" || path.startsWith("/dat-hang");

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

export function FocusedHeader({ checkout }: { checkout: boolean }) {
	const [back, setBack] = useState("/san-pham");
	useEffect(() => {
		try {
			const last = sessionStorage.getItem(LAST_BROWSE);
			if (last?.startsWith("/")) setBack(last);
		} catch {
			/* keep /san-pham */
		}
	}, []);
	return (
		<header className="focus-header">
			<div className="focus-header-inner">
				{checkout ? (
					<Link className="focus-back" href="/gio-hang">
						<ChevronLeft aria-hidden="true" />
						<span className="focus-long">Quay lại giỏ hàng</span>
						<span className="focus-short">Giỏ hàng</span>
					</Link>
				) : (
					<Link className="focus-back" href={back}>
						<ChevronLeft aria-hidden="true" />
						<span className="focus-long">Tiếp tục mua sắm</span>
						<span className="focus-short">Mua tiếp</span>
					</Link>
				)}
				<Link className="wordmark" href="/" aria-label="ELIMAZ — Trang chủ">
					<BrandLogo />
				</Link>
				<span className="focus-safe">
					<LockKeyhole aria-hidden="true" />
					<span>Thanh toán an toàn</span>
				</span>
			</div>
		</header>
	);
}

export function FocusedFooter() {
	return (
		<footer className="focus-footer">
			<div className="focus-footer-inner">
				<Link href="/thong-tin/kiem-hang">Kiểm tra hàng khi nhận</Link>
				<Link href="/thong-tin/doi-san-pham">Đổi size trong 7 ngày</Link>
				<Link href="/thong-tin/bao-mat">Chính sách bảo mật</Link>
				<Link href="/thong-tin/dieu-khoan">Điều khoản mua hàng</Link>
				<a href={support.zalo} target="_blank" rel="noopener noreferrer">
					Cần hỗ trợ? Chat Zalo ELIMAZ
				</a>
			</div>
		</footer>
	);
}
