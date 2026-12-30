import { CtvAcceptTerms, CtvApplyForm } from "../../../components/ctv/CtvForms";
import { CtvChip, CtvNotice, CtvShell } from "../../../components/ctv/CtvShell";
import Link from "../../../components/SmartLink";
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
			? Math.max(0, Math.min(100, (b.approved / m.nextPayoutThreshold) * 100))
			: 0;
	return (
		<CtvShell tab="" title="Tổng quan">
			{m.termsRequired && <CtvAcceptTerms terms={m.termsRequired} />}
			<div className="ctv-ov">
				<div className="ctv-card ctv-row ctv-code">
					<div>
						<small>{m.code ? "Mã của bạn" : "Tài khoản cộng tác viên"}</small>
						{m.code && <b data-testid="ctv-code">{m.code}</b>}
						{m.statusReason && <small>{m.statusReason}</small>}
					</div>
					<CtvChip tone={m.status === "active" ? "ok" : ""} testId="ctv-status">
						{statusLabel(m.status)}
					</CtvChip>
				</div>
				<dl className="ctv-stats">
					{(
						[
							["Được duyệt", b.approved],
							["Dự kiến", b.estimated],
							["Chờ duyệt", b.pending],
							["Đã trả", b.paid],
						] as const
					).map(([name, value]) => (
						<div key={name}>
							<dt>{name}</dt>
							<dd>{money(value)}</dd>
						</div>
					))}
				</dl>
				<div className="ctv-card ctv-progress">
					<small id="ctv-progress-title">
						Tiến độ tới {money(m.nextPayoutThreshold)} để được chi trả
					</small>
					<div
						className="ctv-bar"
						role="progressbar"
						aria-labelledby="ctv-progress-title"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(progress)}
					>
						<i style={{ width: `${progress}%` }} />
					</div>
					<small>
						{money(b.approved)} / {money(m.nextPayoutThreshold)} · ELIMAZ chỉ
						trả khi số dư được duyệt đạt {money(m.nextPayoutThreshold)}.
					</small>
				</div>
				{m.code && (
					<>
						<Link
							className="btn btn-dark ctv-make"
							href="/tai-khoan/ctv/lien-ket"
						>
							Tạo link
						</Link>
						<Link className="btn btn-line ctv-see" href="/tai-khoan/ctv/don">
							Xem đơn
						</Link>
					</>
				)}
			</div>
		</CtvShell>
	);
}
