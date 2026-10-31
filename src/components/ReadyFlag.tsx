"use client";
import { useEffect } from "react";
import "../features/zod-jitless";

/**
 * Forms are handled by React. On a slow connection a shopper can press "Gửi" before React has attached, and the
 * browser then submits the form itself: the page reloads and everything typed is lost (seen on WebKit, owner
 * 2026-10-25). The inline guard in the layout holds such submits until this flag is set; forms that work without
 * JavaScript on purpose carry an `action` (search) and are left alone.
 */
export const READY_GUARD = `document.addEventListener("submit",function(e){if(!window.__elimazReady&&e.target&&!e.target.getAttribute("action"))e.preventDefault()},true);`;
export function ReadyFlag() {
	useEffect(() => {
		(window as unknown as { __elimazReady?: boolean }).__elimazReady = true;
	}, []);
	return null;
}
