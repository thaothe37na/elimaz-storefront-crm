"use client";
import { useEffect } from "react";
import { StateBlock } from "../components/lab/StateBlock";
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
		<StateBlock
			icon="info"
			level={1}
			className="state-page"
			title="Chưa thể tải thông tin"
			text="Vui lòng thử lại. Các lựa chọn trong giỏ vẫn được giữ."
		>
			<button type="button" className="btn btn-dark" onClick={reset}>
				Thử lại
			</button>
		</StateBlock>
	);
}
