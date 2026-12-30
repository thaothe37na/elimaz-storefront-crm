import { notFound, redirect } from "next/navigation";
import {
	CtvLinkTool,
	CtvPayoutForm,
} from "../../../../components/ctv/CtvForms";
import { CtvOrders } from "../../../../components/ctv/CtvOrders";
import {
	CtvChip,
	CtvNotice,
	CtvShell,
} from "../../../../components/ctv/CtvShell";
import {
	dayOf,
	payoutLabel,
	periodLabel,
} from "../../../../features/affiliate/portal";
import { money } from "../../../../features/format/money";
import { dataOf } from "../../../../server/crm/affiliate";
import { ctvContext } from "../../../../server/affiliate/portal-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Cộng tác viên",
	referrer: "no-referrer" as const,
};
const TABS = ["lien-ket", "don", "thanh-toan", "thong-ke"];
const TITLES: Record<string, string> = {
	"lien-ket": "Link giới thiệu",
	don: "Đơn đã ghi nhận",
	"thanh-toan": "Thanh toán",
	"thong-ke": "Thống kê 30 ngày",
};

export default async function Page({
	params,
}: {
	params: Promise<{ tab: string }>;
}) {
	const { tab } = await params;
	if (!TABS.includes(tab)) notFound();
	const { portal, origin } = await ctvContext(`/tai-khoan/ctv/${tab}`);
	const answer = portal ? await portal.me() : null;
	if (
		answer &&
		!answer.ok &&
		answer.kind === "final" &&
		answer.error === "not_affiliate"
	)
		redirect("/tai-khoan/ctv");
	const me = dataOf(answer);
	const shell = (children: React.ReactNode) => (
		<CtvShell tab={tab} title={TITLES[tab]}>
			{children}
		</CtvShell>
	);
	const down = shell(
		<CtvNotice>Chưa tải được dữ liệu, vui lòng thử lại sau ít phút.</CtvNotice>,
	);
	if (!portal || !me) return down;

	if (tab === "lien-ket") {
		const links = dataOf(await portal.links());
		return links
			? shell(
					<CtvLinkTool code={me.code} origin={origin} links={links.items} />,
				)
			: down;
	}
	if (tab === "don") {
		const orders = dataOf(await portal.orders());
		if (!orders) return down;
		return shell(
			orders.items.length === 0 ? (
				<p className="muted">Chưa có đơn nào từ link của bạn.</p>
			) : (
				<CtvOrders orders={orders.items} />
			),
		);
	}
	if (tab === "thanh-toan") {
		const payouts = dataOf(await portal.payouts());
		if (!payouts) return down;
		const p = me.profile;
		return shell(
			<>
				<h2>Các kỳ chi trả</h2>
				{payouts.items.length === 0 ? (
					<p className="muted">Chưa có kỳ chi trả nào.</p>
				) : (
					<ul className="ctv-list">
						{payouts.items.map((x) => (
							<li
								key={x.period}
								className={x.status === "failed" ? "ctv-soft" : undefined}
								data-testid="ctv-payout"
							>
								<div className="ctv-row">
									<b>Kỳ {periodLabel(x.period)}</b>
									<CtvChip tone={x.status === "paid" ? "ok" : ""}>
										{payoutLabel(x.status)}
									</CtvChip>
								</div>
								{x.status === "failed" ? (
									<p>
										Chuyển khoản lỗi, dồn sang kỳ sau · Thực nhận {money(x.net)}
									</p>
								) : (
									<dl className="ctv-kv ctv-kv-3">
										<div>
											<dt>Tổng</dt>
											<dd>{money(x.gross)}</dd>
										</div>
										<div>
											<dt>Thuế</dt>
											<dd>{money(x.taxWithheld)}</dd>
										</div>
										<div>
											<dt>Thực nhận</dt>
											<dd>{money(x.net)}</dd>
										</div>
									</dl>
								)}
								{x.referenceLast4 && (
									<small>Mã giao dịch ••••{x.referenceLast4}</small>
								)}
							</li>
						))}
					</ul>
				)}
				<h2>Hồ sơ nhận tiền</h2>
				{p.exists && (
					<div className="ctv-card ctv-row ctv-top" data-testid="ctv-profile">
						<div>
							<b>{p.bankName}</b>
							<small>
								••••{p.bankLast4} · {p.accountHolder}
							</small>
							<small>
								Số định danh ••••{p.idLast4}
								{p.taxCodeLast4 ? ` · MST ••••${p.taxCodeLast4}` : ""}
							</small>
						</div>
						<CtvChip tone={p.verified ? "ok" : ""}>
							{p.verified ? "Đã xác minh" : "Đang chờ xác minh"}
						</CtvChip>
					</div>
				)}
				<CtvPayoutForm exists={p.exists} />
			</>,
		);
	}
	const to = new Date();
	const stats = dataOf(
		await portal.stats(new Date(to.getTime() - 30 * 86_400_000), to),
	);
	if (!stats) return down;
	const peak = Math.max(1, ...stats.byDay.map((d) => d.clicks + d.orders));
	return shell(
		<>
			<dl className="ctv-stats ctv-stats-2">
				<div>
					<dt>Lượt bấm</dt>
					<dd>
						<span data-testid="ctv-clicks">
							{stats.clicks.toLocaleString("vi-VN")}
						</span>
					</dd>
				</div>
				<div>
					<dt>Đơn</dt>
					<dd>{stats.orders.toLocaleString("vi-VN")}</dd>
				</div>
			</dl>
			<h2>Theo ngày</h2>
			{stats.byDay.length === 0 && (
				<p className="muted">Chưa có lượt bấm nào trong 30 ngày qua.</p>
			)}
			<ul className="ctv-list">
				{stats.byDay.map((d) => (
					<li key={d.day}>
						<div className="ctv-row">
							<b>{dayOf(d.day)}</b>
							<span className="muted">
								{d.clicks.toLocaleString("vi-VN")} lượt bấm ·{" "}
								{d.orders.toLocaleString("vi-VN")} đơn
							</span>
						</div>
						<div className="ctv-bar" aria-hidden="true">
							<i
								style={{ width: `${((d.clicks + d.orders) / peak) * 100}%` }}
							/>
						</div>
					</li>
				))}
			</ul>
		</>,
	);
}
