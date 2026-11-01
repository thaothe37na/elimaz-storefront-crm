export const support = {
	// One contact point for advice, care and complaints (owner brief): Zalo, no phone line.
	zalo: "https://zalo.me/266922216953909495", // Zalo OA "Elimaz fashion" (owner, 2026-10-24)
	label: "Zalo ELIMAZ",
	hours: "8:30–17:30, thứ Hai–Chủ nhật",
};
/**
 * Footer "Chúng tôi chấp nhận": only what a website order can use today. Nhanh orders (2026-10-23, last 30 days)
 * also show bank transfers, but those are taken by staff; the website has no transfer step yet, so it is not listed
 * until checkout offers it.
 */
export const acceptedPayments = [
	{ icon: "cash", label: "Thanh toán khi nhận hàng (COD)" },
] as const;
/** Sales policy (owner 27/10/2026): orders arrive within these days; also the product page's "Dự kiến nhận hàng". */
export const delivery = { minDays: 3, maxDays: 5 } as const;
const deliveryDays = `${delivery.minDays}–${delivery.maxDays} ngày`;
/**
 * Copy naming the free-shipping threshold says {freeShip}; the amount comes from SITE_FREE_SHIP_THRESHOLD, so the
 * policy pages, FAQ and product page never disagree with the threshold checkout applies. Without a threshold the
 * text that names it is left out.
 */
export const vnd = (amount: number) => `${amount.toLocaleString("vi-VN")}đ`;
export function withFreeShip(text: string, threshold?: number | null) {
	if (!text.includes("{freeShip}")) return text;
	return threshold ? text.replaceAll("{freeShip}", vnd(threshold)) : null;
}
/**
 * The red line running across the top of every page (owner 2026-10-28: a moving, eye-catching bar in the sale red so
 * shoppers see it at once). Standing shop policies only; the free-shipping line drops out without a threshold.
 */
export const announcements = [
	"Miễn phí giao hàng cho đơn từ {freeShip}",
	`Nhận hàng trong ${deliveryDays}`,
	"Đổi size trong 7 ngày",
	"Kiểm tra hàng khi nhận",
	"Thanh toán khi nhận hàng (COD)",
	"ELIMAZ · Feel free to buy",
];
export function announcementLines(threshold?: number | null) {
	return announcements.flatMap((text) => withFreeShip(text, threshold) ?? []);
}
type Section = { title: string; paragraphs: string[] };
// Privacy-page cookie paragraph. ANALYTICS_CONSENT=off (owner 31/10, while testing) loads the measuring tools without
// the cookie bar, so the page must not claim it asks first.
const COOKIE_TEXT =
	"Website dùng cookie cần thiết cho phiên đăng nhập và bảo mật, cùng bộ nhớ trình duyệt để giữ giỏ hàng. Chỉ khi bạn bấm “Chấp nhận tất cả”, website mới dùng thêm Google Analytics và Microsoft Clarity để hiểu cách trang được sử dụng, và Meta Pixel để đo hiệu quả quảng cáo trên Facebook, Instagram. Các công cụ này chỉ nhận mã sản phẩm, số lượng, giá trị và mã đơn hàng, không nhận họ tên, số điện thoại, địa chỉ hay email của bạn. Bạn có thể đổi lựa chọn ở “Cài đặt cookie” cuối trang.";
const COOKIE_TEXT_NO_BAR =
	"Website dùng cookie cần thiết cho phiên đăng nhập và bảo mật, cùng bộ nhớ trình duyệt để giữ giỏ hàng. Website cũng dùng Google Analytics và Microsoft Clarity để hiểu cách trang được sử dụng, và Meta Pixel để đo hiệu quả quảng cáo trên Facebook, Instagram. Các công cụ này chỉ nhận mã sản phẩm, số lượng, giá trị và mã đơn hàng, không nhận họ tên, số điện thoại, địa chỉ hay email của bạn. Bạn có thể chặn chúng bằng cài đặt trình duyệt, hoặc liên hệ ELIMAZ để rút lại sự đồng ý.";
export function policyPage(
	slug: string,
	threshold?: number | null,
	{ askConsent = true } = {},
) {
	const page = pages[slug];
	if (!page) return undefined;
	return {
		...page,
		sections: page.sections.flatMap((s) => {
			const title = withFreeShip(s.title, threshold);
			const paragraphs = s.paragraphs.map((p) =>
				withFreeShip(
					p === COOKIE_TEXT && !askConsent ? COOKIE_TEXT_NO_BAR : p,
					threshold,
				),
			);
			return title && paragraphs.every((p) => p !== null)
				? [{ title, paragraphs: paragraphs as string[] }]
				: [];
		}),
	};
}
/** Policy pages: copy from the approved prototype (design.js `policy`, approved-updates u-policy-layout). */
export const pages: Record<string, { title: string; sections: Section[] }> = {
	"giao-hang": {
		title: "Giao hàng & đặt hàng",
		sections: [
			{
				title: `Giao hàng trong ${deliveryDays}`,
				paragraphs: [
					`ELIMAZ giao hàng toàn quốc trong ${deliveryDays} kể từ ngày đặt hàng. Ngày nhận dự kiến hiện trên trang sản phẩm và khi đặt hàng.`,
				],
			},
			{
				title: "Miễn phí giao hàng từ {freeShip}",
				paragraphs: [
					"Miễn phí giao hàng cho đơn từ {freeShip}. Phí với đơn dưới ngưỡng và điều kiện áp dụng được xác nhận cùng đơn.",
				],
			},
			{
				title: "Đặt hàng trên website",
				paragraphs: ["Chọn màu, kích cỡ và điền thông tin người nhận."],
			},
			{
				title: "Xác nhận đơn",
				paragraphs: [
					"ELIMAZ liên hệ kiểm tra hàng, phí giao và hình thức thu tiền trước khi xử lý.",
				],
			},
			{
				title: "Theo dõi giao hàng",
				paragraphs: [
					"Dùng liên kết theo dõi được cung cấp sau khi đơn được tiếp nhận.",
				],
			},
		],
	},
	"doi-san-pham": {
		title: "Đổi sản phẩm & hỗ trợ sau mua",
		sections: [
			{
				title: "Thời hạn đổi sản phẩm",
				paragraphs: [
					"ELIMAZ hỗ trợ đổi sản phẩm trong 7 ngày. Với đơn đặt trên website, thời hạn tính từ ngày giao hàng thành công.",
				],
			},
			{
				title: "Điều kiện sản phẩm đổi",
				paragraphs: [
					"Giữ nguyên tem, nhãn và tình trạng ban đầu; sản phẩm chưa sử dụng, chưa giặt, chưa chỉnh sửa và không có mùi hoặc vết bẩn.",
				],
			},
			{
				title: "Liên hệ trước khi gửi hàng",
				paragraphs: [
					"Chuẩn bị mã đơn, mẫu cần đổi, màu/size mong muốn và ảnh sản phẩm nếu cần. Nhắn Zalo ELIMAZ để được kiểm tra và hướng dẫn gửi.",
				],
			},
			{
				title: "Giá và chi phí khi đổi",
				paragraphs: [
					"ELIMAZ xác nhận mẫu còn hàng, khoản chênh lệch và phí phát sinh nếu có trước khi bạn gửi hàng. Chưa gửi sản phẩm khi chưa thống nhất phương án.",
				],
			},
			{
				title: "Trường hợp cần hỗ trợ riêng",
				paragraphs: [
					"Nếu nhận sai hàng hoặc cần kiểm tra lỗi sản phẩm, gửi thông tin và ảnh cho ELIMAZ để kiểm tra. Nhu cầu trả hàng hoặc hoàn tiền được xem xét riêng; gửi yêu cầu chưa phải kết quả xử lý.",
				],
			},
			{
				title: "Theo dõi yêu cầu",
				paragraphs: [
					"Giữ mã đơn và thông tin trao đổi. ELIMAZ hỗ trợ từ 8:30 đến 17:30, thứ Hai đến Chủ nhật.",
				],
			},
		],
	},
	"thanh-toan": {
		title: "Thông tin thu tiền",
		sections: [
			{
				title: "Chưa thu tiền trên website",
				paragraphs: [
					"Đặt đơn không thực hiện giao dịch thanh toán trực tuyến.",
				],
			},
			{
				title: "Xác nhận cùng nhân viên",
				paragraphs: [
					"Hình thức thu tiền và số tiền phải trả được thông báo khi xác nhận đơn.",
				],
			},
		],
	},
	"bao-mat": {
		title: "Bảo mật và bảo vệ dữ liệu cá nhân",
		sections: [
			{
				title: "Cam kết bảo mật thông tin khách hàng",
				paragraphs: [
					"ELIMAZ cam kết bảo mật thông tin khách hàng. Thông tin bạn cung cấp chỉ dùng để xử lý đơn hàng và hỗ trợ sau mua; ELIMAZ không bán, không cho thuê và không chia sẻ cho bên khác, trừ đơn vị vận chuyển cần tên, số điện thoại và địa chỉ để giao đơn của bạn.",
				],
			},
			{
				title: "Dữ liệu ELIMAZ thu thập",
				paragraphs: [
					"Khi đặt hàng: họ tên, số điện thoại, địa chỉ nhận hàng và ghi chú do khách cung cấp. Khi tạo tài khoản: họ tên, email, số điện thoại liên hệ và mật khẩu (chỉ lưu dạng đã mã hóa). Khi gửi yêu cầu hỗ trợ: nội dung và ảnh đính kèm.",
					"Website không thu thập thông tin thẻ hoặc tài khoản thanh toán. Giỏ hàng chỉ lưu mã sản phẩm và số lượng trên trình duyệt của bạn.",
					"Quà sinh nhật (không bắt buộc): sau khi đặt hàng, nếu bạn chọn nhận quà, ELIMAZ lưu ngày và tháng sinh (không lưu năm) cùng số điện thoại và email của đơn, chỉ để gửi mã quà sinh nhật qua Zalo hoặc email bạn chọn. Bạn bỏ nhận bất cứ lúc nào bằng liên kết trong tin hoặc nhắn Zalo ELIMAZ.",
				],
			},
			{
				title: "Mục đích xử lý",
				paragraphs: [
					"Tiếp nhận, xác nhận và giao đơn hàng; hỗ trợ hủy, đổi sản phẩm và giải đáp yêu cầu; quản lý tài khoản và đăng nhập. ELIMAZ không dùng dữ liệu đơn hàng để gửi quảng cáo khi chưa có sự đồng ý của bạn.",
				],
			},
			{
				title: "Chia sẻ dữ liệu",
				paragraphs: [
					"Thông tin đơn được chuyển vào hệ thống quản lý bán hàng của ELIMAZ để nhân viên xử lý. Tên, số điện thoại và địa chỉ nhận hàng được chia sẻ với đơn vị vận chuyển bạn chọn để giao hàng. ELIMAZ không bán dữ liệu cá nhân cho bên khác.",
				],
			},
			{
				title: "Cookie và lưu trữ trên trình duyệt",
				paragraphs: [COOKIE_TEXT],
			},
			{
				title: "Quyền của bạn",
				paragraphs: [
					"Bạn có thể xem và cập nhật thông tin tài khoản tại mục Tài khoản; yêu cầu cung cấp, chỉnh sửa, hạn chế xử lý hoặc xóa dữ liệu, hoặc rút lại sự đồng ý bằng cách liên hệ ELIMAZ. Việc xóa có thể bị giới hạn với dữ liệu đơn hàng cần lưu theo quy định.",
				],
			},
			{
				title: "Lưu trữ và liên hệ",
				paragraphs: [
					"Thời hạn lưu trữ cụ thể và thông tin bộ phận phụ trách dữ liệu được ELIMAZ công bố khi hoàn tất chính sách. Mọi yêu cầu về dữ liệu cá nhân, nhắn Zalo ELIMAZ (8:30–17:30, thứ Hai–Chủ nhật).",
				],
			},
		],
	},
	"dieu-khoan": {
		title: "Điều khoản mua hàng",
		sections: [
			{
				title: "Thông tin sản phẩm",
				paragraphs: [
					"Giá và tình trạng hàng được kiểm tra khi đặt. Trường hợp cần điều chỉnh được xác nhận với khách.",
				],
			},
			{
				title: "Tiếp nhận và xác nhận",
				paragraphs: [
					"Thông báo đã tiếp nhận đơn chưa đồng nghĩa đơn đã được xác nhận giao.",
				],
			},
			{
				title: "Hỗ trợ sau mua",
				paragraphs: [
					"Yêu cầu hủy, đổi hoặc trả được kiểm tra theo tình trạng đơn.",
				],
			},
		],
	},
};
/** FAQ groups from approved-updates.js uFAQ. */
export const faq: Record<string, [string, string][]> = {
	"Đặt hàng": [
		[
			"Có cần tài khoản để mua không?",
			"Không cần tạo tài khoản. Bạn chọn màu/size, thêm giỏ và nhập thông tin nhận hàng.",
		],
		[
			"Đặt xong đã được xác nhận chưa?",
			"Thông báo tiếp nhận cho biết yêu cầu đã được ghi nhận. ELIMAZ còn kiểm tra hàng và liên hệ xác nhận.",
		],
		[
			"Website đã thu tiền chưa?",
			"Website chưa tích hợp thanh toán trực tuyến. ELIMAZ xác nhận hình thức thu tiền cùng đơn.",
		],
	],
	"Giao hàng": [
		[
			"Bao lâu thì nhận được hàng?",
			`ELIMAZ giao hàng trong ${deliveryDays} kể từ ngày đặt hàng.`,
		],
		[
			"Đơn nào được miễn phí giao hàng?",
			"Đơn từ {freeShip} được miễn phí giao hàng. Phí cho đơn dưới ngưỡng được xác nhận trước khi giao.",
		],
		[
			"Khi nào biết phí và tiến độ?",
			"Phí giao được xác nhận cùng đơn. Sau tiếp nhận, bạn xem tiến độ bằng liên kết theo dõi được cấp.",
		],
		[
			"Chưa thấy đơn cập nhật thì làm gì?",
			"Giữ mã đơn và liên hệ ELIMAZ. Không đặt lại chỉ vì kết quả gửi đơn đang được kiểm tra.",
		],
	],
	"Đổi sản phẩm": [
		[
			"Thời hạn đổi là bao lâu?",
			"ELIMAZ hỗ trợ đổi sản phẩm trong 7 ngày; với đơn online tính từ khi giao hàng thành công.",
		],
		[
			"Cần chuẩn bị gì khi đổi?",
			"Giữ tem nhãn và tình trạng ban đầu, chưa dùng/giặt/chỉnh sửa; liên hệ kèm mã đơn và nhu cầu trước khi gửi.",
		],
		[
			"Gửi yêu cầu là đã đổi hoặc hoàn tiền chưa?",
			"Chưa. Nhân viên kiểm tra và thống nhất phương án trước khi thực hiện.",
		],
	],
	"Kích cỡ & hỗ trợ": [
		[
			"Làm sao chọn size đúng mẫu?",
			"Xem thông số của mẫu nếu đã có, kết hợp cách đo. Chưa có thông số thì nhờ ELIMAZ tư vấn, không áp bảng của mẫu khác.",
		],
		["Hỗ trợ lúc nào?", "8:30–17:30 từ thứ Hai đến Chủ nhật qua Zalo ELIMAZ."],
		[
			"Cần bổ sung ảnh cho hồ sơ ở đâu?",
			"Mở hồ sơ hỗ trợ được cấp cho bạn, xem yêu cầu bổ sung rồi gửi nội dung hoặc ảnh theo hướng dẫn.",
		],
	],
};
/** Policies whose terms the company has not confirmed yet: approved PolicyPending layout, only known facts. */
export const pendingPages: Record<
	string,
	{ title: string; lead: string; known: string[] }
> = {
	"du-lieu-ca-nhan": {
		title: "Bảo vệ dữ liệu cá nhân",
		lead: "Thông báo xử lý dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP đang được ELIMAZ hoàn thiện. Dưới đây là những điều ELIMAZ đang áp dụng; chi tiết xem Chính sách bảo mật & Cookie.",
		known: [
			"ELIMAZ chỉ thu thập thông tin cần để giao đơn và hỗ trợ bạn: họ tên, số điện thoại, địa chỉ nhận hàng, email nếu bạn nhập.",
			"Website không thu thập thông tin thẻ hoặc tài khoản thanh toán.",
			"Tên, số điện thoại và địa chỉ nhận hàng chỉ được chia sẻ với đơn vị vận chuyển để giao hàng. ELIMAZ không bán dữ liệu cá nhân cho bên khác.",
			"Bạn có thể yêu cầu xem, sửa, hạn chế xử lý hoặc xóa dữ liệu, hoặc rút lại sự đồng ý, qua Zalo ELIMAZ.",
		],
	},
	"so-huu-tri-tue": {
		title: "Quyền sở hữu trí tuệ",
		lead: "Quy định chi tiết về sử dụng nội dung của ELIMAZ đang được hoàn thiện.",
		known: [
			"Tên, logo ELIMAZ, ảnh sản phẩm và nội dung trên website thuộc về Công ty Cổ phần ELIMAZ.",
			"Vui lòng không sao chép, chỉnh sửa hoặc dùng các nội dung này cho mục đích thương mại khi chưa có sự đồng ý của ELIMAZ.",
			"Nếu bạn thấy nội dung của ELIMAZ bị dùng sai hoặc nội dung trên website ảnh hưởng tới quyền của bạn, hãy báo qua Zalo ELIMAZ.",
		],
	},
	"kiem-hang": {
		title: "Chính sách kiểm hàng",
		lead: "Điều kiện kiểm hàng khi nhận đang được ELIMAZ hoàn thiện. Nếu cần xác nhận trước khi đặt, bạn liên hệ ELIMAZ.",
		known: [
			"ELIMAZ kiểm tra hàng và liên hệ xác nhận trước khi bàn giao đơn vị vận chuyển.",
			"Nếu nhận sai hoặc lỗi sản phẩm, giữ nguyên tem nhãn và gửi ảnh cho ELIMAZ để được kiểm tra.",
		],
	},
	"khieu-nai": {
		title: "Tiếp nhận và giải quyết khiếu nại",
		lead: "Quy trình và thời hạn phản hồi chi tiết đang được ELIMAZ hoàn thiện. Bạn vẫn có thể gửi khiếu nại qua các kênh dưới đây.",
		known: [
			"Zalo ELIMAZ, 8:30–17:30 từ thứ Hai đến Chủ nhật.",
			"Với đơn đã đặt trên website: mở đơn hàng và chọn “Liên hệ về đơn” để gửi nội dung kèm ảnh; mỗi yêu cầu có mã hồ sơ để theo dõi.",
			"Gửi yêu cầu chưa đồng nghĩa yêu cầu đã được chấp nhận; ELIMAZ kiểm tra và phản hồi phương án.",
		],
	},
};
