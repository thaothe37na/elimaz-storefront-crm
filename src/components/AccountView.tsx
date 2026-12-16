"use client";
import { ArrowRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
	AuthError,
	authRequest,
	getVerificationEmail,
	setVerificationEmail,
} from "../features/account/client";
import { safeReturnPath } from "../features/account/paths";
import { usePromotions } from "../features/promotions/client";
import {
	HUMAN_CHECK_MESSAGE,
	isHumanCheckCode,
} from "../features/security/human-check";
import { Dialog } from "./Dialog";
import { FormField } from "./FormField";
import Link from "./SmartLink";
export type AccountCustomer = {
	id: string;
	name: string;
	email: string;
	contactPhone?: string | null;
	acceptedTerms?: boolean | null;
};
function Password({ name, label }: { name: string; label: string }) {
	const [show, setShow] = useState(false);
	return (
		<label className="fld2 form-field" htmlFor={name}>
			<span id={name + "-label"}>{label}</span>
			<span className="pw password-field">
				<input
					id={name}
					name={name}
					aria-labelledby={name + "-label"}
					type={show ? "text" : "password"}
					placeholder={
						name === "passwordConfirm" ? "Nhập lại mật khẩu" : "Nhập mật khẩu"
					}
					autoComplete={
						name === "currentPassword" ? "current-password" : "new-password"
					}
					minLength={8}
					maxLength={128}
					required
				/>
				<button
					type="button"
					onClick={() => setShow((x) => !x)}
					aria-pressed={show}
					aria-label={(show ? "Ẩn " : "Hiện ") + label.toLowerCase()}
				>
					{show ? "Ẩn" : "Hiện"}
				</button>
			</span>
		</label>
	);
}
function Terms() {
	return (
		<label className="chk account-consent">
			<input type="checkbox" name="terms" required />
			<span>
				Tôi đồng ý{" "}
				<Link href="/thong-tin/dieu-khoan" className="lnk">
					Điều khoản
				</Link>{" "}
				và đã đọc{" "}
				<Link href="/thong-tin/bao-mat" className="lnk">
					Chính sách bảo mật
				</Link>
			</span>
		</label>
	);
}
export function AccountView({
	view,
	customer,
	providers = [],
	orders = [],
	affiliate = false,
}: {
	/** CTV programme on (AFFILIATE_ENABLED): shows the "Cộng tác viên" card. */
	affiliate?: boolean;
	view: string;
	customer?: AccountCustomer;
	providers?: string[];
	orders?: { publicRef: string; code?: string | null }[];
}) {
	const router = useRouter(),
		params = useSearchParams(),
		promos = usePromotions();
	const [error, setError] = useState(""),
		[status, setStatus] = useState(""),
		[busy, setBusy] = useState(false),
		[logout, setLogout] = useState(false),
		[email, setEmail] = useState(getVerificationEmail),
		[cooldown, setCooldown] = useState(0);
	const logoutFocus = useRef<HTMLElement | null>(null);
	const [token] = useState(() => params.get("token") ?? "");
	const next = safeReturnPath(params.get("next"));
	const verified = params.get("state") === "verified";
	const linkExpired = params.get("state") === "expired";
	// Redirected here from a protected page: the session ended (design AccountSessionExpired).
	const sessionEnded =
		view === "dang-nhap" &&
		next !== "/tai-khoan" &&
		next.startsWith("/tai-khoan/");
	useEffect(() => {
		if (token) history.replaceState(null, "", location.pathname);
	}, [token]);
	useEffect(() => {
		if (cooldown <= 0) return;
		const timer = setTimeout(() => setCooldown((x) => x - 1), 1000);
		return () => clearTimeout(timer);
	}, [cooldown]);
	function message(e: unknown) {
		if (e instanceof AuthError) {
			if (isHumanCheckCode(e.code)) return HUMAN_CHECK_MESSAGE;
			if (e.status === 429)
				return view === "dang-nhap"
					? "Đăng nhập tạm giới hạn. Vui lòng đợi rồi thử lại hoặc liên hệ ELIMAZ."
					: "Thao tác tạm giới hạn. Vui lòng đợi rồi thử lại.";
			if (e.code === "EMAIL_NOT_VERIFIED")
				return "Vui lòng xác minh email trước khi đăng nhập.";
			if (view === "dang-ky" && (e.status === 0 || e.status >= 500))
				return "Chưa gửi được email. Thông tin đăng ký vẫn được giữ. Bạn có thể yêu cầu gửi lại email.";
			if (e.status === 0 || e.status >= 500)
				return "Chưa thể kết nối. Thông tin đã nhập vẫn được giữ.";
			if (view === "dat-lai-mat-khau")
				return "Liên kết đặt lại mật khẩu đã hết hạn hoặc không còn sử dụng được. Yêu cầu liên kết mới.";
		}
		if (view === "dang-ky")
			return "Kiểm tra email, số điện thoại và xác nhận mật khẩu.";
		return view === "dang-nhap"
			? "Thông tin đăng nhập chưa đúng. Kiểm tra lại email và mật khẩu."
			: "Chưa thể hoàn tất. Kiểm tra thông tin hoặc thử lại.";
	}
	async function submit(e: React.SubmitEvent<HTMLFormElement>) {
		e.preventDefault();
		const data = new FormData(e.currentTarget);
		setError("");
		setStatus("");
		const value = (key: string) => String(data.get(key) ?? "").trim();
		const raw = (key: string) => String(data.get(key) ?? "");
		if (
			["dang-ky", "dat-lai-mat-khau"].includes(view) &&
			raw("password") !== raw("passwordConfirm")
		) {
			setError("Mật khẩu xác nhận chưa khớp.");
			return;
		}
		setBusy(true);
		try {
			if (view === "dang-ky") {
				await authRequest("sign-up/email", {
					name: value("fullName"),
					email: value("email"),
					contactPhone: value("phone").replace(/^\+84/, "0"),
					password: raw("password"),
					acceptedTerms: data.get("terms") === "on",
					callbackURL: location.origin + "/tai-khoan/xac-minh?state=verified",
				});
				setVerificationEmail(value("email"));
				router.push("/tai-khoan/xac-minh");
			} else if (view === "dang-nhap") {
				await authRequest("sign-in/email", {
					email: value("email"),
					password: raw("currentPassword"),
				});
				router.replace(next);
				router.refresh();
			} else if (view === "quen-mat-khau") {
				await authRequest("request-password-reset", {
					email: value("email"),
					redirectTo: location.origin + "/tai-khoan/dat-lai-mat-khau",
				});
				setStatus(
					"Nếu email khớp một tài khoản, hướng dẫn đặt lại mật khẩu sẽ được gửi đến email đó. Kiểm tra thư rác nếu chưa thấy. Không cần gửi yêu cầu liên tục.",
				);
			} else if (view === "dat-lai-mat-khau") {
				await authRequest("reset-password", {
					newPassword: raw("password"),
					token,
				});
				setStatus(
					"Đã đặt mật khẩu mới. Bạn có thể đăng nhập lại bằng mật khẩu vừa tạo.",
				);
			} else if (view === "ho-so") {
				await authRequest("update-user", { name: value("fullName") });
				setStatus("Đã lưu thông tin cá nhân.");
				router.refresh();
			} else if (view === "hoan-thien") {
				await authRequest("update-user", {
					name: value("fullName"),
					contactPhone: value("phone").replace(/^\+84/, "0"),
					acceptedTerms: data.get("terms") === "on",
				});
				router.replace(next);
				router.refresh();
			} else if (view === "xac-minh") {
				await authRequest("send-verification-email", {
					email: value("email"),
					callbackURL: location.origin + "/tai-khoan/xac-minh?state=verified",
				});
				setStatus(
					"Nếu cần xác minh, liên kết mới sẽ được gửi đến email đã nhập.",
				);
				setCooldown(60);
			}
		} catch (e) {
			setError(message(e));
		} finally {
			setBusy(false);
		}
	}
	async function social(provider: string) {
		setBusy(true);
		setError("");
		try {
			const response = await authRequest<{ url: string }>("sign-in/social", {
				provider,
				callbackURL: location.origin + "/tai-khoan/hoan-thien",
				errorCallbackURL: location.origin + "/tai-khoan/dang-nhap?error=social",
			});
			if (!response.url || new URL(response.url).protocol !== "https:")
				throw new Error("INVALID_PROVIDER");
			location.assign(response.url);
		} catch (e) {
			setError(message(e));
			setBusy(false);
		}
	}
	const labels: Record<string, string> = {
		"dang-nhap": "Chào mừng trở lại",
		"dang-ky": "Tạo tài khoản ELIMAZ",
		"quen-mat-khau": "Quên mật khẩu?",
		"dat-lai-mat-khau": "Đặt mật khẩu mới",
		"xac-minh": verified ? "Email đã được xác minh" : "Kiểm tra email",
		"ho-so": "Thông tin cá nhân",
		"don-hang": "Đơn hàng",
		"hoan-thien": "Hoàn thiện tài khoản",
		"tong-quan": "Chào " + (customer?.name || "bạn"),
	};
	const protectedView = ["tong-quan", "ho-so", "don-hang"].includes(view);
	const feedback = (
		<>
			{sessionEnded && !error && (
				<div className="account-status" role="status">
					<strong>Phiên đăng nhập đã hết hiệu lực</strong>
					<p>
						Đăng nhập lại để xem dữ liệu tài khoản. Giỏ mua sắm vẫn được giữ;
						thông tin đơn không hiển thị tại đây.
					</p>
				</div>
			)}
			{view === "xac-minh" && linkExpired && !status && (
				<div className="ferr field-error" role="alert">
					<strong>Liên kết xác minh chưa thể sử dụng</strong>
					<p>
						Liên kết có thể hết hạn hoặc không hợp lệ. Yêu cầu liên kết mới để
						tiếp tục.
					</p>
				</div>
			)}
			{error && (
				<p className="ferr field-error" role="alert">
					{error}
				</p>
			)}
			{status && (
				<p className="account-status" role="status">
					{status}
				</p>
			)}
		</>
	);
	let content;
	if (view === "tong-quan")
		content = (
			<>
				<p className="muted">
					Một nơi để theo dõi đơn đã liên kết và quản lý thông tin cá nhân.
				</p>
				<div className="account-cards">
					<Link href="/tai-khoan/don-hang">
						<h2>Đơn hàng</h2>
						<p>Xem tiến độ và mở chi tiết từng đơn.</p>
						<span>
							Xem đơn hàng <ArrowRight aria-hidden="true" />
						</span>
					</Link>
					<Link href="/tai-khoan/ho-so">
						<h2>Thông tin cá nhân</h2>
						<p>Cập nhật tên và email liên hệ.</p>
						<span>
							Chỉnh thông tin <ArrowRight aria-hidden="true" />
						</span>
					</Link>
					<Link href="/yeu-thich">
						<h2>Sản phẩm yêu thích</h2>
						<p>Các mẫu đã lưu để xem lại hoặc thêm vào giỏ.</p>
						<span>
							Xem yêu thích <ArrowRight aria-hidden="true" />
						</span>
					</Link>
					{affiliate && (
						<Link href="/tai-khoan/ctv" data-testid="account-ctv">
							<h2>Cộng tác viên</h2>
							<p>Chia sẻ link ELIMAZ, theo dõi đơn và hoa hồng.</p>
							<span>
								Mở trang cộng tác viên <ArrowRight aria-hidden="true" />
							</span>
						</Link>
					)}
					{promos?.flags.loyalty && (
						<Link href="/thanh-vien" data-testid="account-loyalty">
							<h2>Điểm thành viên</h2>
							<p>Xác minh số điện thoại để xem điểm.</p>
							<span>
								Tìm hiểu chương trình <ArrowRight aria-hidden="true" />
							</span>
						</Link>
					)}
				</div>
				<div className="helpbox help-panel">
					<h2>ELIMAZ đồng hành cùng bạn</h2>
					<p>Cần hỗ trợ với đơn cũ hoặc thông tin tài khoản?</p>
					<Link className="lnk" href="/thong-tin/lien-he">
						Liên hệ ELIMAZ
					</Link>
				</div>
			</>
		);
	else if (view === "don-hang")
		content = (
			<>
				<p className="muted account-note">
					Chỉ hiển thị đơn đã được liên kết và cấp quyền cho tài khoản này.
				</p>
				{orders.length ? (
					<div className="accorders account-order-list">
						{orders.map((order) => (
							<article className="gl account-order-card" key={order.publicRef}>
								<div>
									<Link href={"/don-hang/" + order.publicRef}>
										{order.code ?? order.publicRef}
									</Link>
									<span className="account-order-status">Chờ xác nhận</span>
								</div>
								<Link
									className="btn btn-line"
									href={"/don-hang/" + order.publicRef}
									aria-label={"Xem đơn hàng " + (order.code ?? order.publicRef)}
								>
									Xem đơn hàng
								</Link>
							</article>
						))}
					</div>
				) : (
					<div className="fstate inline-state">
						<h2>Chưa có đơn hàng trong tài khoản</h2>
						<p>
							Chưa thấy đơn đã mua trước đây? Bạn có thể tra cứu hoặc nhờ ELIMAZ
							kiểm tra.
						</p>
						<Link className="btn btn-dark" href="/san-pham">
							Khám phá sản phẩm
						</Link>
						<Link className="lnk" href="/tra-cuu">
							Tra cứu đơn đã mua
						</Link>
					</div>
				)}
			</>
		);
	else if (view === "ho-so")
		content = (
			<form className="formcard account-form" onSubmit={submit}>
				<FormField
					id="fullName"
					name="fullName"
					label="Họ và tên"
					defaultValue={customer?.name}
					autoComplete="name"
					placeholder="Nhập họ và tên"
					minLength={2}
					maxLength={100}
					required
				/>
				<FormField
					id="profilePhone"
					label="Số điện thoại liên hệ"
					value={customer?.contactPhone ?? ""}
					hint="Chưa xác minh số điện thoại. Liên hệ ELIMAZ nếu cần thay đổi."
					readOnly
				/>
				<FormField
					id="profileEmail"
					label="Email tài khoản"
					value={customer?.email ?? ""}
					hint="Liên hệ ELIMAZ nếu cần đổi email đăng nhập."
					readOnly
				/>
				{feedback}
				<button className="btn btn-dark wide" disabled={busy}>
					{busy ? "Đang lưu…" : "Lưu thông tin"}
				</button>
			</form>
		);
	else if (view === "xac-minh")
		content = verified ? (
			<>
				<p>Tài khoản đã sẵn sàng. Đăng nhập để tiếp tục.</p>
				<Link className="btn btn-dark" href="/tai-khoan/dang-nhap">
					Đăng nhập
				</Link>
			</>
		) : (
			<>
				<p>Mở email xác minh ELIMAZ gửi đến địa chỉ bạn vừa đăng ký.</p>
				<p className="muted">
					Chưa thấy email? Kiểm tra thư rác hoặc gửi lại bên dưới.
				</p>
				<form className="formcard account-form" onSubmit={submit}>
					<FormField
						id="verifyEmail"
						name="email"
						label="Email"
						type="email"
						value={email}
						onChange={(e) => setEmail(e.target.value)}
						placeholder="Email đã đăng ký"
						required
					/>
					{feedback}
					<button className="btn btn-line" disabled={busy || cooldown > 0}>
						{cooldown
							? "Gửi lại sau " + cooldown + "s"
							: "Gửi lại email xác minh"}
					</button>
				</form>
				<Link className="lnk" href="/tai-khoan/dang-nhap">
					Quay lại đăng nhập
				</Link>
			</>
		);
	else if (view === "quen-mat-khau" && status)
		content = (
			<>
				{feedback}
				<Link className="btn btn-line" href="/tai-khoan/dang-nhap">
					Quay lại đăng nhập
				</Link>
			</>
		);
	else if (view === "dat-lai-mat-khau" && (status || !token))
		content = (
			<>
				{feedback}
				{!token && !status && (
					<div className="ferr field-error" role="alert">
						<strong>Liên kết đã hết hiệu lực</strong>
						<p>
							Liên kết đặt lại mật khẩu đã hết hạn hoặc không còn sử dụng được.
						</p>
					</div>
				)}
				<Link
					className="btn btn-line"
					href={status ? "/tai-khoan/dang-nhap" : "/tai-khoan/quen-mat-khau"}
				>
					{status ? "Đăng nhập" : "Yêu cầu liên kết mới"}
				</Link>
			</>
		);
	else
		content = (
			<>
				{["dang-nhap", "dang-ky"].includes(view) && providers.length > 0 && (
					<>
						<div className="row2 account-social">
							{providers.map((provider) => (
								<button
									type="button"
									className="btn btn-line"
									key={provider}
									disabled={busy}
									onClick={() => social(provider)}
								>
									<span aria-hidden="true" className="social-glyph">
										{provider === "google" ? "G" : "f"}
									</span>
									{provider === "google" ? "Google" : "Facebook"}
								</button>
							))}
						</div>
						<p className="or account-divider">hoặc sử dụng tài khoản ELIMAZ</p>
					</>
				)}
				{view === "quen-mat-khau" && (
					<p className="muted">
						Nhập email đã đăng ký để nhận hướng dẫn đặt lại mật khẩu.
					</p>
				)}
				<form className="formcard account-form" onSubmit={submit}>
					{["dang-ky", "hoan-thien"].includes(view) && (
						<FormField
							id="fullName"
							name="fullName"
							label="Họ và tên"
							defaultValue={customer?.name}
							autoComplete="name"
							placeholder="Nhập họ và tên"
							required
							minLength={2}
							maxLength={100}
						/>
					)}
					{["dang-nhap", "dang-ky", "quen-mat-khau"].includes(view) && (
						<FormField
							id="email"
							name="email"
							label="Email"
							type="email"
							autoComplete="email"
							placeholder={
								view === "dang-ky"
									? "Ví dụ: ten@example.com"
									: "Nhập email đã đăng ký"
							}
							hint={
								view === "dang-ky"
									? "Để xác minh và khôi phục tài khoản."
									: undefined
							}
							required
							maxLength={254}
						/>
					)}
					{["dang-ky", "hoan-thien"].includes(view) && (
						<FormField
							id="phone"
							name="phone"
							label="Số điện thoại"
							type="tel"
							autoComplete="tel"
							placeholder="Nhập số điện thoại liên hệ"
							pattern="(0|\+84)[0-9]{9}"
							required
						/>
					)}
					{view === "dang-nhap" ? (
						<Password name="currentPassword" label="Mật khẩu" />
					) : view === "dang-ky" || view === "dat-lai-mat-khau" ? (
						<>
							<Password
								name="password"
								label={
									view === "dat-lai-mat-khau" ? "Mật khẩu mới" : "Mật khẩu"
								}
							/>
							<p className="muted text-xs">Tối thiểu 8 ký tự.</p>
							<Password
								name="passwordConfirm"
								label={
									view === "dat-lai-mat-khau"
										? "Xác nhận mật khẩu mới"
										: "Xác nhận mật khẩu"
								}
							/>
						</>
					) : null}
					{view === "dang-nhap" && (
						<Link
							className="lnk account-forgot"
							href="/tai-khoan/quen-mat-khau"
						>
							Quên mật khẩu?
						</Link>
					)}
					{["dang-ky", "hoan-thien"].includes(view) && <Terms />}
					{feedback}
					<button className="btn btn-dark wide" disabled={busy}>
						{busy
							? "Đang xử lý…"
							: view === "dang-ky"
								? "Đăng ký"
								: view === "dang-nhap"
									? "Đăng nhập"
									: view === "quen-mat-khau"
										? "Gửi hướng dẫn"
										: view === "hoan-thien"
											? "Hoàn tất"
											: "Lưu mật khẩu mới"}
					</button>
				</form>
				{view === "dang-nhap" && (
					<p className="center account-switch">
						Chưa có tài khoản?{" "}
						<Link className="lnk" href="/tai-khoan/dang-ky">
							Đăng ký ngay
						</Link>
					</p>
				)}
				{view === "quen-mat-khau" && (
					<Link className="lnk" href="/tai-khoan/dang-nhap">
						Quay lại đăng nhập
					</Link>
				)}
				{view === "dang-ky" && (
					<p className="center account-switch">
						Đã có tài khoản?{" "}
						<Link className="lnk" href="/tai-khoan/dang-nhap">
							Đăng nhập
						</Link>
					</p>
				)}
			</>
		);
	return (
		<div
			className={
				"narrow2 " +
				(protectedView ? "wide2 account-layout" : "auth auth-layout")
			}
		>
			{protectedView ? (
				<nav className="accnav account-nav" aria-label="Tài khoản">
					<Link
						href="/tai-khoan"
						aria-current={view === "tong-quan" ? "page" : undefined}
					>
						Tổng quan
					</Link>
					<Link
						href="/tai-khoan/don-hang"
						aria-current={view === "don-hang" ? "page" : undefined}
					>
						Đơn hàng
					</Link>
					<Link
						href="/tai-khoan/ho-so"
						aria-current={view === "ho-so" ? "page" : undefined}
					>
						Thông tin cá nhân
					</Link>
					<button
						onClick={(event) => {
							logoutFocus.current = event.currentTarget;
							setLogout(true);
						}}
					>
						Đăng xuất
					</button>
				</nav>
			) : null}
			<section className="account-content">
				<span className="eyebrow">ELIMAZ · Dành riêng cho bạn</span>
				<h1 className="h-disp">{labels[view]}</h1>
				{params.get("error") === "social" && (
					<p role="alert" className="ferr field-error">
						Chưa thể hoàn tất đăng nhập xã hội. Bạn có thể dùng email và mật
						khẩu.
					</p>
				)}
				{["tong-quan", "don-hang"].includes(view) && feedback}
				{content}
				{!protectedView && (
					<div className="account-guest">
						<Link
							className="lnk"
							href={next.startsWith("/dat-hang") ? next : "/san-pham"}
						>
							Tiếp tục mua không cần đăng nhập
						</Link>
					</div>
				)}
			</section>
			<Dialog
				title="Đăng xuất khỏi ELIMAZ?"
				returnFocusRef={logoutFocus}
				open={logout}
				onOpenChange={setLogout}
			>
				<div className="formcard">
					<p>
						Thông tin tài khoản sẽ không còn hiển thị trên thiết bị này. Các món
						trong giỏ mua sắm hiện tại vẫn được giữ.
					</p>
					<button
						className="btn btn-dark"
						disabled={busy}
						onClick={async () => {
							setBusy(true);
							try {
								await authRequest("sign-out", {});
								router.replace("/tai-khoan/dang-nhap");
								router.refresh();
							} catch (e) {
								setError(message(e));
								setLogout(false);
							} finally {
								setBusy(false);
							}
						}}
					>
						Đăng xuất
					</button>
					<button className="btn btn-line" onClick={() => setLogout(false)}>
						Ở lại tài khoản
					</button>
				</div>
			</Dialog>
		</div>
	);
}
