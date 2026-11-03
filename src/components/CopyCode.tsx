"use client";
import { useState } from "react";
import { Icon } from "./lab/Icon";

/**
 * "Mã: ECV26.002" under the product title, SHEIN-style: quiet text with a small copy icon. Shoppers paste the code
 * into Zalo or the search; staff look it up in Nhanh. Without clipboard access the code is selected instead.
 */
export function CopyCode({ code }: { code: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<button
			type="button"
			className="copy copy-code"
			aria-label={`Sao chép mã sản phẩm ${code}`}
			title="Sao chép mã"
			onClick={async (e) => {
				const target = e.currentTarget.querySelector("b");
				try {
					await navigator.clipboard.writeText(code);
				} catch {
					if (target) {
						const range = document.createRange();
						range.selectNodeContents(target);
						getSelection()?.removeAllRanges();
						getSelection()?.addRange(range);
					}
					return;
				}
				setCopied(true);
				setTimeout(() => setCopied(false), 1800);
			}}
		>
			Mã: <b>{code}</b>
			<Icon name={copied ? "check" : "copy"} />
			<span role="status">{copied ? "Đã sao chép" : ""}</span>
		</button>
	);
}
