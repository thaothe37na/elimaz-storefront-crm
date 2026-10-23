// Any other route: a neutral text skeleton with the progress bar (listing routes have their own grid skeleton).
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
