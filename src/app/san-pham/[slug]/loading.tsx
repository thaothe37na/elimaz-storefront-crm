// Product detail: neutral skeleton with the progress bar (the listing grid skeleton would jump).
export default function Loading() {
	return (
		<div
			className="shell-container page-skeleton"
			role="status"
			aria-busy="true"
			aria-label="Đang tải trang"
		>
			<span />
			<span />
			<span />
		</div>
	);
}
