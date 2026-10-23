"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

/**
 * The product code as a tappable chip (owner 2026-10-24): shoppers paste it into Zalo or the search, staff look it
 * up in Nhanh. Falls back to selecting the text where the clipboard is not available.
 */
export function CopyCode({ code }: { code: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<button
			type="button"
			className="copy-code"
			aria-label={`Sao chép mã sản phẩm ${code}`}
			onClick={async (e) => {
				const chip = e.currentTarget;
				try {
					await navigator.clipboard.writeText(code);
				} catch {
					const range = document.createRange();
					range.selectNodeContents(chip.querySelector("span") ?? chip);
					const selection = getSelection();
					selection?.removeAllRanges();
					selection?.addRange(range);
					return;
				}
				setCopied(true);
				setTimeout(() => setCopied(false), 2000);
			}}
		>
			<small>Mã</small>
			<span>{code}</span>
			{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
			<em role="status">{copied ? "Đã sao chép" : ""}</em>
		</button>
	);
}
