// Listing routes: product-grid skeleton while the page streams in.
export default function Loading() {
	return (
		<>
			<div className="route-progress" aria-hidden="true" />
			<div
				className="shell-container loading-page"
				role="status"
				aria-busy="true"
			>
				<p className="loading-title">Đang tải sản phẩm</p>
				<div className="product-grid" aria-hidden="true">
					{[0, 1, 2, 3].map((i) => (
						<div className="skeleton-card" key={i}>
							<span />
							<span />
							<span />
						</div>
					))}
				</div>
			</div>
		</>
	);
}
