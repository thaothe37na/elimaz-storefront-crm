// Any other route: the lab's page skeleton (listing routes have their own grid skeleton).
export default function Loading() {
	return (
		<div
			className="skpage page-skeleton"
			role="status"
			aria-busy="true"
			aria-label="Đang tải trang"
		>
			<div className="sk" style={{ height: 28, width: "60%" }} />
			<div className="sk" style={{ height: 14, width: "80%" }} />
			<div className="sk" style={{ height: 14, width: "55%" }} />
			<div className="sk" style={{ height: 14, width: "70%" }} />
			<div className="skgrid">
				{[0, 1, 2, 3].map((i) => (
					<div key={i} className="sk" style={{ aspectRatio: "3 / 4" }} />
				))}
			</div>
			<span className="sr">Đang tải trang</span>
		</div>
	);
}
