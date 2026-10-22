// Any other route: a thin progress bar and a neutral text skeleton (listing routes have their own grid skeleton).
export default function Loading() {
	return (
		<>
			<div className="route-progress" aria-hidden="true" />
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
		</>
	);
}
