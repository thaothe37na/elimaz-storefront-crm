"use client";
import { QRCodeCanvas } from "qrcode.react";
import {
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { PublicApiError } from "../features/commerce/contracts";
import {
	clock,
	msLeft,
	type TransferData,
	type TransferPhase,
	transferPhase,
} from "../features/checkout/transfer";
import { money } from "../features/format/money";
import { Icon } from "./lab/Icon";
import { StateBlock } from "./lab/StateBlock";
import { useSupport } from "./SupportContext";

const ASK_EVERY = 5_000;
/** Long after the deadline the CRM is still not done: keep looking, less often. */
const ASK_SLOW = 30_000;
const DONE: TransferPhase[] = [
	"paid",
	"overdue",
	"closed",
	"shipped",
	"cash",
	"none",
];

/**
 * The bank transfer screen: the QR the CRM made, the amount, the transfer content, the countdown, and what became of
 * it. It asks again every 5 s while the page is looked at; only the CRM's answer turns it into "Đã nhận tiền" or
 * "đã hủy", never the clock on this device. Used after ordering, on the order page, and by staff's payment links.
 */
export function TransferPanel({
	load,
	onData,
	title = true,
	level = 2,
	overdueActions,
	paidText = "ELIMAZ đã nhận đủ tiền và sẽ chuẩn bị đơn cho bạn.",
	missing,
}: {
	/** Asks the server; must stay the same function between renders. */
	load: () => Promise<TransferData>;
	/** Every answer, with the screen it leads to. */
	onData?: (data: TransferData, phase: TransferPhase) => void;
	/** false: the page around it already has the heading (order page). */
	title?: boolean;
	/** 1 when the panel is the page's own heading. */
	level?: 1 | 2;
	/** "Đặt lại" (absent on a staff link: its end does not cancel the order). */
	overdueActions?: ReactNode;
	paidText?: string;
	/** What to show when the server says there is no such transfer (a wrong link). */
	missing?: ReactNode;
}) {
	const support = useSupport();
	const [answer, setAnswer] = useState<(TransferData & { at: number }) | null>(
			null,
		),
		[now, setNow] = useState(0),
		[problem, setProblem] = useState<"" | "offline" | "missing">(""),
		[round, setRound] = useState(0);
	const tell = useRef(onData);
	tell.current = onData;
	const left = answer?.payment
		? msLeft(answer.payment.expiresAt, answer, now)
		: 0;
	const phase = answer ? transferPhase(answer, left) : null;
	const done = !!phase && DONE.includes(phase);

	useEffect(() => {
		if (done || problem === "missing") return;
		let live = true,
			timer: ReturnType<typeof setTimeout> | undefined,
			asking = false;
		async function ask() {
			if (asking || !live) return;
			asking = true;
			clearTimeout(timer);
			let wait = ASK_EVERY;
			try {
				const data = await load();
				if (!live) return;
				const at = Date.now();
				const rest = data.payment
					? msLeft(data.payment.expiresAt, { serverNow: data.serverNow, at }, at)
					: 0;
				if (rest < -600_000) wait = ASK_SLOW;
				setNow(at);
				setAnswer({ ...data, at });
				setProblem("");
				tell.current?.(data, transferPhase(data, rest));
			} catch (e) {
				if (!live) return;
				setProblem(
					e instanceof PublicApiError && e.code === "NOT_FOUND"
						? "missing"
						: "offline",
				);
			} finally {
				asking = false;
				// A hidden page (the shopper is in the bank app) waits; coming back asks at once.
				if (live && !document.hidden) timer = setTimeout(ask, wait);
			}
		}
		const seen = () => {
			if (!document.hidden) void ask();
		};
		document.addEventListener("visibilitychange", seen);
		void ask();
		return () => {
			live = false;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", seen);
		};
	}, [load, done, problem === "missing", round]);
	const ticking = phase === "qr";
	useEffect(() => {
		if (!ticking) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);

	const zalo = (
		<a
			className="btn btn-line"
			href={support.zalo}
			target="_blank"
			rel="noopener noreferrer"
		>
			Nhắn Zalo ELIMAZ
		</a>
	);
	const Heading = level === 1 ? "h1" : "h2";
	if (problem === "missing") return missing ?? null;
	if (!answer)
		return problem ? (
			<div className="warnbox" role="alert">
				<Icon name="info" />
				<span>Chưa tải được mã QR. Đơn không bị ảnh hưởng.</span>
				<button
					type="button"
					className="btn btn-line sm"
					onClick={() => {
						setProblem("");
						setRound((n) => n + 1);
					}}
				>
					Thử lại
				</button>
			</div>
		) : (
			<p className="muted" role="status">
				Đang tải mã QR…
			</p>
		);
	const p = answer.payment;
	const received = answer.received ?? 0;
	if (phase === "none") return null;
	if (phase === "paid") {
		// A code that ended otherwise may have asked for another amount: the order's own total counts then.
		const due = p?.status === "paid" ? p.amount : answer.settledTotal;
		const extra = due ? received - due : 0;
		return (
			<StateBlock
				icon="check"
				role="status"
				level={level}
				className="pay-state ok"
				title="Đã nhận tiền"
				text={
					<>
						{paidText}
						{extra > 0 &&
							` Bạn chuyển dư ${money(extra)}, ELIMAZ sẽ liên hệ để hoàn lại.`}
					</>
				}
			/>
		);
	}
	if (phase === "shipped")
		return (
			<StateBlock
				icon="truck"
				role="status"
				level={level}
				className="pay-state"
				title="Đơn đã gửi, thanh toán khi nhận hàng"
				text="Đơn đã được bàn giao vận chuyển. Bạn trả tiền cho nhân viên giao hàng, không cần chuyển khoản nữa."
			/>
		);
	if (phase === "cash")
		return (
			<StateBlock
				icon="truck"
				role="status"
				level={level}
				className="pay-state"
				title="Đơn đã chuyển sang thanh toán khi nhận hàng"
				text={`Bạn trả ${money(answer.cashDue ?? 0)} cho nhân viên giao hàng, không cần chuyển khoản nữa.`}
			/>
		);
	if (phase === "overdue") {
		const text =
			received > 0
				? `ELIMAZ đã nhận ${money(received)} và sẽ liên hệ với bạn về số tiền này.`
				: "Nếu bạn đã chuyển tiền, nhắn ELIMAZ kèm mã đơn để được kiểm tra.";
		const actions = (
			<>
				{overdueActions}
				{zalo}
			</>
		);
		return title ? (
			<StateBlock
				icon="clock"
				role="status"
				level={level}
				className="pay-state"
				title="Đơn đã hủy vì quá hạn thanh toán"
				text={text}
			>
				{actions}
			</StateBlock>
		) : (
			<div className="pay" role="status">
				<p>{text}</p>
				<div className="row2">{actions}</div>
			</div>
		);
	}
	if (phase === "closed")
		return title ? (
			<StateBlock
				icon="info"
				role="status"
				level={level}
				className="pay-state"
				title="Mã QR này không còn hiệu lực"
				text="Vui lòng không chuyển tiền theo mã này. Nhắn ELIMAZ nếu bạn cần thanh toán hoặc đã chuyển tiền."
			>
				{zalo}
			</StateBlock>
		) : null;
	if (!p) return null;
	if (phase === "checking")
		return (
			<StateBlock
				icon="clock"
				role="status"
				level={level}
				className="pay-state"
				title="Đã hết giờ chuyển khoản"
				text="ELIMAZ đang kiểm tra ngân hàng lần cuối. Nếu bạn vừa chuyển, vui lòng giữ trang này; nếu chưa, đừng chuyển nữa."
			/>
		);
	const rest = p.amount - received;
	// Part of the money is here: the QR holds the full amount, so scanning it again would pay too much.
	const partial = received > 0 && rest > 0;
	return (
		<section className="pay" aria-label="Chuyển khoản QR">
			{title && (
				<Heading className="h-disp">
					{partial ? "Chuyển nốt phần còn thiếu" : "Quét mã để thanh toán"}
				</Heading>
			)}
			<p className="pay-time">
				<Icon name="clock" />
				<span>
					Còn <b data-testid="pay-countdown">{clock(left)}</b> để chuyển khoản
				</span>
			</p>
			{partial && (
				<div className="warnbox" role="status">
					<Icon name="info" />
					<span>
						ELIMAZ đã nhận {money(received)}, còn thiếu{" "}
						<strong>{money(rest)}</strong>. Chuyển thêm đúng số này với cùng nội
						dung bên dưới.
					</span>
				</div>
			)}
			<div className={"pay-body" + (partial ? " no-qr" : "")}>
				{!partial && <QrPicture payload={p.qrPayload} name={p.transferCode} />}
				<dl className="pay-rows">
					<Row label="Số tiền" value={String(partial ? rest : p.amount)}>
						<b className="money">{money(partial ? rest : p.amount)}</b>
					</Row>
					<Row label="Nội dung chuyển khoản" value={p.transferCode}>
						<b>{p.transferCode}</b>
					</Row>
					<Row label="Số tài khoản" value={p.accountNumber}>
						<b>{p.accountNumber}</b>
						<small>
							{p.bankName}
							<br />
							{p.accountName}
						</small>
					</Row>
				</dl>
			</div>
			<p className="muted sm">
				Giữ nguyên nội dung chuyển khoản để ELIMAZ nhận ra đơn của bạn. Trang tự
				báo khi tiền đến, không cần gửi ảnh chụp.
			</p>
			{problem && (
				<p className="muted sm" role="status">
					Mất kết nối, đang thử lại…
				</p>
			)}
		</section>
	);
}

function Row({
	label,
	value,
	children,
}: {
	label: string;
	value: string;
	children: ReactNode;
}) {
	const [copied, setCopied] = useState(false);
	return (
		<div>
			<dt>{label}</dt>
			<dd>{children}</dd>
			<button
				type="button"
				className="btn btn-line sm"
				aria-label={`Sao chép ${label.toLowerCase()}`}
				onClick={async (e) => {
					const text = e.currentTarget.parentElement?.querySelector("dd b");
					try {
						await navigator.clipboard.writeText(value);
					} catch {
						// No clipboard here: select the text so the shopper can copy it.
						if (text) getSelection()?.selectAllChildren(text);
						return;
					}
					setCopied(true);
					setTimeout(() => setCopied(false), 1800);
				}}
			>
				{copied ? "Đã chép" : "Sao chép"}
			</button>
			<span className="sr-only" role="status">
				{copied ? `Đã sao chép ${label.toLowerCase()}` : ""}
			</span>
		</div>
	);
}

/**
 * The QR as a real picture (not a canvas), so a shopper on her phone can press and hold it, or save it, and open it
 * from the bank app. Drawn on this device: the payload goes to no one.
 */
function QrPicture({ payload, name }: { payload: string; name: string }) {
	const [url, setUrl] = useState("");
	const canvas = useRef<HTMLCanvasElement>(null);
	// The canvas draws in its own effect, and a child's effects always run before its parent's: it is complete here.
	useEffect(() => {
		if (canvas.current) setUrl(canvas.current.toDataURL("image/png"));
	}, [payload]);
	const file = `ELIMAZ-${name}.png`;
	async function save(e: React.MouseEvent) {
		// A phone's share sheet offers "Lưu hình ảnh"; elsewhere the link downloads the file.
		if (!matchMedia("(pointer: coarse)").matches || !navigator.canShare) return;
		const bytes = Uint8Array.from(atob(url.split(",")[1] ?? ""), (c) =>
			c.charCodeAt(0),
		);
		const files = [new File([bytes], file, { type: "image/png" })];
		if (!navigator.canShare({ files })) return;
		e.preventDefault();
		await navigator.share({ files }).catch(() => {});
	}
	return (
		<div className="pay-qr">
			<QRCodeCanvas
				key={payload}
				ref={canvas}
				value={payload}
				size={720}
				marginSize={4}
				level="M"
				hidden
			/>
			{url ? (
				<img
					src={url}
					alt="Mã QR chuyển khoản"
					width={240}
					height={240}
					data-payload={payload}
				/>
			) : (
				<span className="pay-qr-wait" />
			)}
			{url && (
				<a className="btn btn-line sm" href={url} download={file} onClick={save}>
					Lưu ảnh QR
				</a>
			)}
		</div>
	);
}
