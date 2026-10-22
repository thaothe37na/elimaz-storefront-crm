import Link from "./SmartLink";
// Shown while customer accounts are not enabled (no mail provider yet): guests can still order and follow orders.
export function AccountUnavailable() {
	return (
		<div className="shell-container order-lookup">
			<p className="kicker">ELIMAZ / TÀI KHOẢN</p>
			<h1>Tài khoản ELIMAZ sắp ra mắt</h1>
			<p className="lookup-lead">
				Bạn vẫn đặt hàng bình thường mà không cần tài khoản. Sau khi đặt, đơn
				hàng được lưu trên trình duyệt này để bạn xem lại bất cứ lúc nào.
			</p>
			<section className="lookup-help">
				<Link className="button full" href="/san-pham">
					Tiếp tục mua sắm
				</Link>
				<Link className="text-link" href="/tra-cuu">
					Tra cứu đơn hàng
				</Link>
				<Link className="text-link" href="/thong-tin/lien-he">
					Liên hệ ELIMAZ
				</Link>
			</section>
		</div>
	);
}
