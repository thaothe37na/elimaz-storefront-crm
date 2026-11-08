import { notFound } from "next/navigation";
import Link from "../../../components/SmartLink";
import { guides } from "../../../features/content/guides";
export function generateStaticParams() {
	return guides.map((g) => ({ slug: g.slug }));
}
export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	const guide = guides.find((g) => g.slug === slug);
	return {
		title: guide?.title ?? "Cẩm nang",
		description: guide?.summary,
		...(guide ? { alternates: { canonical: `/cam-nang/${guide.slug}` } } : {}),
	};
}
export default async function Page({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	const guide = guides.find((g) => g.slug === slug);
	if (!guide) notFound();
	return (
		<article className="narrow2 reading-page">
			<div className="crumbs breadcrumbs">
				<Link href="/">Trang chủ</Link>
				<span aria-hidden="true">/</span>
				<Link href="/cam-nang">Cẩm nang</Link>
			</div>
			<h1 className="h-disp">{guide.title}</h1>
			<p className="lookup-lead">{guide.summary}</p>
			{guide.sections.map((s) => (
				<section className="reading-section" key={s.title}>
					<h2>{s.title}</h2>
					{s.paragraphs.map((p) => (
						<p key={p}>{p}</p>
					))}
				</section>
			))}
			<div className="helpbox help-panel">
				<h3>Xem thêm</h3>
				{guide.related.map((r) => (
					<Link key={r.href} className="lnk" href={r.href}>
						{r.label}
					</Link>
				))}
			</div>
		</article>
	);
}
