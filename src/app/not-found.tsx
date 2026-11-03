import { StateBlock } from "../components/lab/StateBlock";
import Link from "../components/SmartLink";
export default function NotFound() {
	return (
		<StateBlock
			icon="search"
			level={1}
			className="state-page"
			title="Trang này không còn ở đây"
			text="Bạn có thể về trang chủ hoặc tìm sản phẩm khác."
		>
			<Link href="/" className="btn btn-dark">
				Về trang chủ
			</Link>
			<Link href="/san-pham" className="btn btn-line">
				Xem sản phẩm
			</Link>
		</StateBlock>
	);
}
