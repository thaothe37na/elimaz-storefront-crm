import { ArrowRight } from "lucide-react";
import Link from "../../components/SmartLink";
import { guides } from "../../features/content/guides";
import { clip } from "../../features/seo/seo";
export const metadata = {
	title: "Cẩm nang mặc đẹp công sở",
	description: clip(
		`Cẩm nang mặc đẹp mỗi ngày từ ELIMAZ: ${guides.map((g) => g.title.toLocaleLowerCase("vi")).join(", ")}.`,
	),
	alternates: { canonical: "/cam-nang" },
};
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
