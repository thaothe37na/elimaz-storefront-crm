import { ArrowRight } from "lucide-react";
import Link from "../../components/SmartLink";
import { guides } from "../../features/content/guides";
export const metadata = { title: "Cẩm nang" };
export default function Page() {
	return (
		<div className="narrow2 reading-page guides-page">
			<p className="eyebrow">ELIMAZ · CẨM NANG</p>
			<h1 className="h-disp">Cẩm nang mặc đẹp mỗi ngày</h1>
			<div className="guide-list">
				{guides.map((g) => (
					<Link key={g.slug} href={"/cam-nang/" + g.slug}>
						<h2>{g.title}</h2>
						<p>{g.summary}</p>
						<span>
							Đọc tiếp <ArrowRight aria-hidden="true" />
						</span>
					</Link>
				))}
			</div>
		</div>
	);
}
