import { notFound, redirect } from "next/navigation";
import {
	CtvLinkTool,
	CtvPayoutForm,
} from "../../../../components/ctv/CtvForms";
import { CtvNotice, CtvShell } from "../../../../components/ctv/CtvShell";
import {
	dayOf,
	orderStateLabel,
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
				<ul className="ctv-list">
					{orders.items.map((o) => (
						<li key={o.id} data-testid="ctv-order">
							<b>{o.orderCodeMasked}</b> · {dayOf(o.createdAt)}
							<br />
							Tiền đủ điều kiện: {money(o.eligibleAmount)} · Hoa hồng:{" "}
							{money(o.commission)}
							<br />
							<span className="muted">{orderStateLabel(o)}</span>
						</li>
					))}
				</ul>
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
							<li key={x.period} data-testid="ctv-payout">
								<b>Kỳ {periodLabel(x.period)}</b> · {payoutLabel(x.status)}
								<br />
								Tổng {money(x.gross)} · Thuế {money(x.taxWithheld)} · Thực nhận{" "}
								{money(x.net)}
								{x.referenceLast4
									? ` · Mã giao dịch ••••${x.referenceLast4}`
									: ""}
							</li>
						))}
					</ul>
				)}
				<h2>Hồ sơ nhận tiền</h2>
				{p.exists ? (
					<p data-testid="ctv-profile">
						{p.bankName} · ••••{p.bankLast4} · {p.accountHolder}
						<br />
						Số định danh ••••{p.idLast4}
						{p.taxCodeLast4 ? ` · Mã số thuế ••••${p.taxCodeLast4}` : ""}
						<br />
						<span className="muted">
							{p.verified
								? "Đã được ELIMAZ xác minh."
								: "Đang chờ ELIMAZ xác minh."}
						</span>
					</p>
				) : (
					<p className="muted">Bạn chưa nhập hồ sơ nhận tiền.</p>
				)}
				<CtvPayoutForm />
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
				<div className="ctv-stat">
					<dt>Lượt bấm</dt>
					<dd>
						<b data-testid="ctv-clicks">{stats.clicks}</b>
					</dd>
				</div>
				<div className="ctv-stat">
					<dt>Đơn</dt>
					<dd>
						<b>{stats.orders}</b>
					</dd>
				</div>
			</dl>
			<h2>Theo ngày</h2>
			<ul className="ctv-list">
				{stats.byDay.map((d) => (
					<li key={d.day}>
						<div className="ctv-row">
							<b>{d.day}</b>
							<span className="muted">
								{d.clicks} lượt bấm · {d.orders} đơn
							</span>
						</div>
						<div className="ctv-bar" aria-hidden="true">
							<i style={{ width: `${((d.clicks + d.orders) / peak) * 100}%` }} />
						</div>
					</li>
				))}
			</ul>
		</>,
	);
}
