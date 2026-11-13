import { resolve } from "node:path";
import { notFound, redirect } from "next/navigation";
import { HomeLooks } from "../../../components/HomeLooks";
import { Crumbs } from "../../../components/lab/Crumbs";
import { StateBlock } from "../../../components/lab/StateBlock";
import Link from "../../../components/SmartLink";
import { support } from "../../../features/content/config";
import { siteConfig } from "../../../server/site/config";
import {
	lookKey,
	lookKeyOf,
	lookPath,
	lookSlug,
} from "../../../features/looks/look-link";
import { catalogAll, readCommerce } from "../../../server/commerce/read";
import { lookSnapshot } from "../../../server/looks/store";
export const dynamic = "force-dynamic";

/** The look a link names (the id part) among the looks staff saved, or undefined. */
function findLook(slug: string) {
	const key = lookKeyOf(slug);
	if (!key) return undefined;
	const dataDir = resolve(process.env.FIXTURE_DATA_DIR ?? ".fixture-data");
	const same = (lookSnapshot(dataDir).looks ?? []).filter(
		(l) => lookKey(l.id) === key,
	);
	// Two looks sharing the first 8 hex is unlikely (random ids), but then the full name part decides.
	return same.find((l) => lookSlug(l) === decodeURIComponent(slug)) ?? same[0];
}

/**
 * One look's own page (owner 13/11): the same block as on the home — photo, pieces with sizes, the whole look's price,
 * "Thêm cả bộ vào giỏ" and "Mua ngay" — for staff to send to a customer. A link with an old occasion name redirects to
 * the current one; while the look is off the home (a piece sold out, switched off, out of its dates) the link still
 * opens and says so.
 */
export default async function Page({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const { slug } = await params;
	const saved = findLook(slug);
	if (!saved) notFound();
	if (decodeURIComponent(slug) !== lookSlug(saved)) redirect(lookPath(saved));
	const api = readCommerce();
	const available = catalogAll(api).filter(
		(p) => p.mediaStatus === "AVAILABLE",
	);
	const look = (api.homeLooks(available, api.categories()) ?? []).find(
		(l) => l.id === saved.id,
	);
	const trail: [string, string?][] = [
		["Trang chủ", "/"],
		["Bộ phối", "/#hom-nay-mac-gi"],
		[saved.name],
	];
	if (!look)
		return (
			<>
				<Crumbs trail={trail} />
				<StateBlock
					icon="gift"
					level={1}
					title={`Bộ phối “${saved.name}” tạm hết`}
					text="Một món trong bộ đã hết hàng hoặc bộ phối đã được thay. Mời bạn xem các bộ phối khác."
				>
					<Link className="btn btn-dark" href="/#hom-nay-mac-gi">
						Xem bộ phối khác
					</Link>
					<Link className="btn btn-line" href="/san-pham?collection=moi">
						Xem hàng mới
					</Link>
				</StateBlock>
			</>
		);
	return (
		<div className="look-page">
			<Crumbs trail={trail} />
			<HomeLooks
				looks={[look]}
				zalo={support.zalo}
				freeShipThreshold={siteConfig().freeShipThreshold || undefined}
				asPage
			/>
		</div>
	);
}

export async function generateMetadata({
	params,
}: {
	params: Promise<{ slug: string }>;
}) {
	const look = findLook((await params).slug);
	if (!look) return { title: "Bộ phối" };
	const title = look.title || `Bộ phối ${look.name.toLowerCase()}`;
	const description =
		look.headline ||
		`Mặc gì cho ${look.name.toLowerCase()}? ELIMAZ phối sẵn cả bộ, bạn chỉ cần chọn size.`;
	return {
		title,
		description,
		alternates: { canonical: lookPath(look) },
		openGraph: {
			type: "website",
			siteName: "ELIMAZ",
			locale: "vi_VN",
			title: `${title} · ELIMAZ`,
			description,
			url: lookPath(look),
			images: [{ url: look.photo, alt: title }],
		},
	};
}
