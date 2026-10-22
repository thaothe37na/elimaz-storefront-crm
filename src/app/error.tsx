"use client";
import { Info } from "lucide-react";
export default function ErrorPage({ reset }: { reset: () => void }) {
	return (
		<div className="shell-container state-page">
			<Info aria-hidden="true" className="state-icon" />
			<h1>Chưa thể tải thông tin</h1>
			<p>Vui lòng thử lại. Các lựa chọn trong giỏ vẫn được giữ.</p>
			<button type="button" className="button full" onClick={reset}>
				Thử lại
			</button>
		</div>
	);
}
