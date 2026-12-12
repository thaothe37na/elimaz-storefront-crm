import { notFound, redirect } from "next/navigation";
import { CampaignHero } from "../../../components/CampaignHero";
import { Catalog } from "../../../components/Catalog";
import { Crumbs } from "../../../components/lab/Crumbs";
import { StateBlock } from "../../../components/lab/StateBlock";
import Link from "../../../components/SmartLink";
import { pageFiltersFromSearch } from "../../../features/catalog/filters";
import { campaignKeyOf } from "../../../features/promotions/campaign-link";
import { catalogPage } from "../../../server/commerce/catalog-page";
import { catalogAll, readCommerce } from "../../../server/commerce/read";
export const dynamic = "force-dynamic";

/**
 * The campaign a link names (the id part) and its current link, or undefined (draft included). COMMERCE_SOURCE=crm:
 * the CRM's webCampaign (Task 463); otherwise the website's own campaigns.
 */
async function findCampaign(slug: string) {
	const key = campaignKeyOf(slug);
	return key ? readCommerce().campaignByKey(key) : undefined;
}
const running = (c: { state: string; startsAt: string; endsAt: string }) =>
	c.state === "enabled" && Date.now() < Date.parse(c.endsAt);

/**
 * One discount campaign's own page (owner 05/11: a link per programme to send to customers). While it runs, or
 * before it starts, it lists every model the campaign covers with the usual filters; once it has ended or staff
 * paused it, the link still opens and says so. A link with an old name redirects to the current one.
 */
export default async function Page({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string }>;
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const { slug } = await params;
	const found = await findCampaign(slug);
	if (!found || found.campaign.state === "draft") notFound();
	const { campaign, path } = found;
	const query = new URLSearchParams();
	for (const [k, v] of Object.entries(await searchParams))
		if (typeof v === "string") query.set(k, v);
	if (`/uu-dai/${decodeURIComponent(slug)}` !== path) {
		const search = query.toString();
		redirect(path + (search ? "?" + search : ""));
	}
	const api = readCommerce();
	if (!running(campaign))
		return (
			<>
				<Crumbs
					trail={[["Trang chủ", "/"], ["Ưu đãi", "/uu-dai"], [campaign.name]]}
				/>
				<StateBlock
					icon="gift"
					level={1}
					title={`Chương trình “${campaign.name}” đã kết thúc`}
					text="Cảm ơn bạn đã quan tâm. Hẹn bạn ở ưu đãi tiếp theo."
				>
					<Link className="btn btn-dark" href="/uu-dai">
						Xem ưu đãi đang có
					</Link>
					<Link className="btn btn-line" href="/san-pham?collection=moi">
						Xem hàng mới
					</Link>
				</StateBlock>
			</>
		);
	let filters;
	try {
		filters = pageFiltersFromSearch(query);
	} catch {
		redirect(path);
	}
	filters = { ...filters, campaign: campaign.id, size: filters.size ?? 20 };
	const page = catalogPage(api, filters);
	// Tabs and the category filter only name categories that have models in this campaign (and their parents).
	const all = api.categories();
	const used = new Set(
		catalogAll(api, { campaign: campaign.id }).map((p) => p.categoryId),
	);
	for (const c of all) if (used.has(c.id) && c.parentId) used.add(c.parentId);
	const scope = api.catalog({ campaign: campaign.id, size: 4 });
	const photos = scope.items
		.map((p) => Object.values(p.galleryByColor)[0]?.[0])
		.filter((x): x is { url: string; alt: string } => !!x);
	return (
		<Catalog
			title="Sản phẩm trong chương trình"
			categories={all.filter((c) => used.has(c.id))}
			categoryId={filters.categoryId}
			items={page.items}
			filters={filters}
			next={page.next}
			total={page.total}
			facets={page.facets}
			colorImages={page.colorImages}
			specOptions={page.specOptions}
			basePath={path}
			head={
				<CampaignHero
					campaign={{
						name: campaign.name,
						percent: campaign.percent,
						startsAt: campaign.startsAt,
						endsAt: campaign.endsAt,
						allowCoupon: campaign.allowCoupon,
						models: scope.total,
						photos,
					}}
				/>
			}
		/>
	);
}

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const found = await findCampaign((await params).slug).catch(() => undefined);
	if (!found || found.campaign.state === "draft") return { title: "Ưu đãi" };
	const { campaign, path } = found;
	const first = readCommerce().catalog({ campaign: campaign.id, size: 1 })
		.items[0];
	const photo = first && Object.values(first.galleryByColor)[0]?.[0];
	const title = `${campaign.name} · Giảm ${campaign.percent}%`;
	const description = running(campaign)
		? `Giảm ${campaign.percent}% đến hết ${new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(campaign.endsAt))} tại ELIMAZ.`
		: "Chương trình đã kết thúc. Xem ưu đãi đang có tại ELIMAZ.";
	return {
		title,
		description,
		alternates: { canonical: path },
		openGraph: {
			type: "website",
			siteName: "ELIMAZ",
			locale: "vi_VN",
			title: `${title} · ELIMAZ`,
			description,
			url: path,
			...(photo ? { images: [{ url: photo.url, alt: photo.alt }] } : {}),
		},
	};
}
