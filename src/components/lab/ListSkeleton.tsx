/** The lab's list skeleton (skel): title line, then grey cards while the products stream in. */
export function ListSkeleton() {
	return (
		<div className="loading-page" role="status" aria-busy="true">
			<div className="list-h">
				<div className="sk" style={{ height: 30, width: "50%" }} />
			</div>
			<div className="list-grid">
				<p className="sr-only loading-title">Đang tải sản phẩm</p>
				<div className="grid" aria-hidden="true">
					{[0, 1, 2, 3, 4, 5].map((i) => (
						<div className="pc" key={i}>
							<div className="im sk" />
							<div className="sk" style={{ height: 14, width: "80%" }} />
							<div className="sk" style={{ height: 14, width: "40%" }} />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
