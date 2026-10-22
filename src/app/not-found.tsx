import { Info } from "lucide-react";
import Link from "../components/SmartLink";
export default function NotFound() {
	return (
		<div className="shell-container state-page">
			<Info aria-hidden="true" className="state-icon" />
			<h1>Trang này không còn ở đây</h1>
			<p>Bạn có thể về trang chủ hoặc tìm sản phẩm khác.</p>
			<Link href="/" className="button full">
				Về trang chủ
			</Link>
		</div>
	);
}
