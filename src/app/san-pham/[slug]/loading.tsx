// Product detail: the lab's product skeleton (photo, then the title, price and size lines).
export default function Loading() {
	return (
		<div
			className="pwrap page-skeleton"
			role="status"
			aria-busy="true"
			aria-label="Đang tải sản phẩm"
		>
			<div className="sk gal-sk" />
			<div className="pinfo">
				<div className="sk" style={{ height: 14, width: "30%" }} />
				<div className="sk" style={{ height: 30, width: "85%" }} />
				<div className="sk" style={{ height: 22, width: "40%" }} />
				<div className="sk" style={{ height: 48, width: "100%" }} />
				<div className="sk" style={{ height: 48, width: "100%" }} />
			</div>
		</div>
	);
}
