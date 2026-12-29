import { CtvAcceptTerms, CtvApplyForm } from "../../../components/ctv/CtvForms";
import { CtvNotice, CtvShell } from "../../../components/ctv/CtvShell";
import { statusLabel } from "../../../features/affiliate/portal";
import { money } from "../../../features/format/money";
import { ctvContext } from "../../../server/affiliate/portal-page";
import {
	dataOf,
	webAffiliateCurrentTerms,
} from "../../../server/crm/affiliate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = {
	title: "Cộng tác viên",
	referrer: "no-referrer" as const,
};

const Down = () => (
	<CtvShell tab="" title="Cộng tác viên" tabs={false}>
		<CtvNotice>
			Chưa mở được trang cộng tác viên, vui lòng thử lại sau ít phút.
		</CtvNotice>
	</CtvShell>
);

export default async function Page() {
	const { customer, client, portal } = await ctvContext("/tai-khoan/ctv");
	const me = portal ? await portal.me() : null;
	if (!me || !client) return <Down />;
	const m = dataOf(me);
	if (!m) {
		// Not a CTV yet: the introduction and the application form.
		if (me.ok || me.kind !== "final" || me.error !== "not_affiliate")
			return <Down />;
		const terms = dataOf(await webAffiliateCurrentTerms(client));
		return (
			<CtvShell tab="" title="Trở thành cộng tác viên ELIMAZ" tabs={false}>
				<p>
					Chia sẻ link sản phẩm ELIMAZ với bạn bè và người theo dõi. Mỗi đơn hợp
					lệ đến từ link của bạn được ghi nhận hoa hồng; ELIMAZ kiểm tra và
					duyệt trước khi trả.
				</p>
				{terms?.published ? (
					<CtvApplyForm
						terms={terms}
						defaults={{
							name: customer.name ?? "",
							phone: customer.contactPhone ?? "",
							email: customer.email ?? "",
						}}
					/>
				) : (
					<CtvNotice>Chương trình chưa mở đăng ký.</CtvNotice>
				)}
			</CtvShell>
		);
	}
	const b = m.balances;
	const progress =
		m.nextPayoutThreshold > 0
			? Math.min(100, (b.approved / m.nextPayoutThreshold) * 100)
			: 0;
	return (
		<CtvShell tab="" title="Tổng quan cộng tác viên">
			<p data-testid="ctv-status">
				Trạng thái: <b>{statusLabel(m.status)}</b>
				{m.statusReason ? ` (${m.statusReason})` : ""}
			</p>
			{m.code && (
				<p>
					Mã của bạn: <b data-testid="ctv-code">{m.code}</b>
				</p>
			)}
			{m.termsRequired && <CtvAcceptTerms terms={m.termsRequired} />}
			<dl className="account-form ctv-stats">
				{(
					[
						["Dự kiến", b.estimated],
						["Chờ duyệt", b.pending],
						["Được duyệt", b.approved],
						["Đã trả", b.paid],
					] as const
				).map(([name, value]) => (
					<div key={name}>
						<dt className="muted">{name}</dt>
						<dd>
							<b>{money(value)}</b>
						</dd>
					</div>
				))}
			</dl>
			<div className="ctv-progress">
				<div
					className="ctv-progress-bar"
					role="progressbar"
					aria-label="Tiến độ tới ngưỡng chi trả"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(progress)}
				>
					<i style={{ width: `${progress}%` }} />
				</div>
				<p className="muted">
					ELIMAZ chi trả khi số dư được duyệt đạt {money(m.nextPayoutThreshold)}.
				</p>
			</div>
		</CtvShell>
	);
}
