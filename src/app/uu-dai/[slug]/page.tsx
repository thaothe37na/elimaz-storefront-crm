import { resolve } from "node:path";
import { notFound, redirect } from "next/navigation";
import { CampaignHero } from "../../../components/CampaignHero";
import { Catalog } from "../../../components/Catalog";
import { Crumbs } from "../../../components/lab/Crumbs";
import { StateBlock } from "../../../components/lab/StateBlock";
import Link from "../../../components/SmartLink";
import { pageFiltersFromSearch } from "../../../features/catalog/filters";
import {
	campaignKey,
	campaignKeyOf,
	campaignPath,
	campaignSlug,
} from "../../../features/promotions/campaign-link";
import { campaignSnapshot } from "../../../server/campaigns/store";
import { catalogPage } from "../../../server/commerce/catalog-page";
import { catalogAll, readCommerce } from "../../../server/commerce/read";
import { promoFlags } from "../../../server/promotions/source";
export const dynamic = "force-dynamic";

/** The campaign a link names (the id part), or undefined. */
function findCampaign(slug: string) {
	const key = campaignKeyOf(slug);
	if (!key || !promoFlags().campaigns) return undefined;
	const dataDir = resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data");
	return campaignSnapshot(dataDir).campaigns.find(
		(c) => campaignKey(c.id) === key,
	);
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
	const campaign = findCampaign(slug);
	if (!campaign || campaign.state === "draft") notFound();
	const query = new URLSearchParams();
	for (const [k, v] of Object.entries(await searchParams))
		if (typeof v === "string") query.set(k, v);
	if (decodeURIComponent(slug) !== campaignSlug(campaign)) {
		const search = query.toString();
		redirect(campaignPath(campaign) + (search ? "?" + search : ""));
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
		redirect(campaignPath(campaign));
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
			basePath={campaignPath(campaign)}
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
	const campaign = findCampaign((await params).slug);
	if (!campaign || campaign.state === "draft") return { title: "Ưu đãi" };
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
		alternates: { canonical: campaignPath(campaign) },
		openGraph: {
			type: "website",
			siteName: "ELIMAZ",
			locale: "vi_VN",
			title: `${title} · ELIMAZ`,
			description,
			url: campaignPath(campaign),
			...(photo ? { images: [{ url: photo.url, alt: photo.alt }] } : {}),
		},
	};
}
