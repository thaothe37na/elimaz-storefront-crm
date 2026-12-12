"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { keepGiftCode } from "../features/birthday/gift-link";

/** Keeps the code of a birthday gift link and takes ?qua= off the address, so it is not shared further. */
export function GiftLink() {
	const code = useSearchParams().get("qua"),
		path = usePathname();
	useEffect(() => {
		// On /huy-nhan-tin, ?qua= is the stop token, not a code.
		if (!code || path === "/huy-nhan-tin" || !keepGiftCode(code)) return;
		const url = new URL(window.location.href);
		url.searchParams.delete("qua");
		window.history.replaceState(window.history.state, "", url);
	}, [code, path]);
	return null;
}
