// Product detail: progress bar and neutral skeleton (the listing grid skeleton would jump).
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
