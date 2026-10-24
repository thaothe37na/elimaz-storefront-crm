"use client";
import "../styles/globals.css";

// Last resort when the root layout itself fails: the same message as error.tsx instead of a blank browser page.
export default function GlobalError({ reset }: { reset: () => void }) {
	return (
		<html lang="vi">
			<body>
				<div className="shell-container state-page">
					<h1>Chưa thể tải thông tin</h1>
					<p>Vui lòng thử lại. Các lựa chọn trong giỏ vẫn được giữ.</p>
					<button type="button" className="button full" onClick={reset}>
						Thử lại
					</button>
				</div>
			</body>
		</html>
	);
}
