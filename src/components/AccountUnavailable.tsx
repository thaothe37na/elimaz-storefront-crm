import { StateBlock } from "./lab/StateBlock";
import Link from "./SmartLink";
// Shown while customer accounts are not enabled (no mail provider yet): guests can still order and follow orders.
export function AccountUnavailable() {
	return (
		<StateBlock
			icon="user"
			level={1}
			className="order-lookup"
			title="Tài khoản ELIMAZ sắp ra mắt"
			text="Bạn vẫn đặt hàng bình thường mà không cần tài khoản. Sau khi đặt, đơn hàng được lưu trên trình duyệt này để bạn xem lại bất cứ lúc nào."
		>
			<Link className="btn btn-dark" href="/san-pham">
				Tiếp tục mua sắm
			</Link>
			<Link className="btn btn-line" href="/tra-cuu">
				Tra cứu đơn hàng
			</Link>
			<Link className="btn btn-line" href="/thong-tin/lien-he">
				Liên hệ ELIMAZ
			</Link>
		</StateBlock>
	);
}
