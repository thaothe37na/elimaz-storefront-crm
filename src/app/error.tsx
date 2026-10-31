"use client";
import { Info } from "lucide-react";
import { useEffect } from "react";
import { reportClientError } from "../features/ui/report-error";

export default function ErrorPage({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => reportClientError(error), [error]);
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
