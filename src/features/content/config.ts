import { money } from "../format/money";
export const support = {
	// Zalo is the main contact for advice, care and complaints (owner brief); since 07/11/2026 the footer and the
	// owner's policy pages also give the hotline and email (SITE_HOTLINE, SITE_EMAIL).
	zalo: "https://zalo.me/266922216953909495", // Zalo OA "Elimaz fashion" (owner, 2026-10-24)
	label: "Zalo ELIMAZ",
	hours: "8:30–17:30, thứ Hai–Chủ nhật",
};
/**
 * Footer "Chúng tôi chấp nhận": only what a website order can use now. Bank transfer by QR while the shop has it
 * switched on in the CRM (wording approved by the owner 31/12/2026, here and in payLine, QR_POLICY and QR_FAQ).
 */
export const acceptedPayments = (bankQr: boolean) => [
	...(bankQr ? [{ icon: "qr" as const, label: "Chuyển khoản QR" }] : []),
	{ icon: "cash" as const, label: "Thanh toán khi nhận hàng (COD)" },
];
/** The short line on product and cart pages. */
export const payLine = (bankQr: boolean) =>
	bankQr
		? "Chuyển khoản QR hoặc trả tiền khi nhận hàng"
		: "Thanh toán khi nhận hàng";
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
/** An FAQ answer with the amounts and support hours in use; null when it names a threshold that is not set. */
export function faqAnswer(
	text: string,
	threshold: number | null | undefined,
	hours: string,
) {
	return withFreeShip(
		text.replaceAll(
			"{hours}",
			hours === support.hours ? "8:30–17:30 từ thứ Hai đến Chủ nhật" : hours,
		),
		threshold,
	);
}
type Contact = {
	name?: string;
	address?: string;
	hotline?: string;
	email?: string;
};
/** As written in the owner's documents; used until the shop fills in its website settings in the CRM. */
const OWNER_CONTACT: Contact = {
	name: "HỘ KINH DOANH HOÀNG THỊ LAN PHƯƠNG",
	address: "Số 10 Bùi Quốc Khái, Phường Hoàng Liệt, Thành phố Hà Nội, Việt Nam",
	hotline: "0982498650",
	email: "Elimazfashion@gmail.com",
};
/** Fills {name}, {address}, {hotline}, {email}; null when the text names a detail the shop left empty. */
function withContact(text: string, contact: Contact) {
	const values: Record<string, string | undefined> = {
		...contact,
		name: contact.name?.toLocaleUpperCase("vi"),
		phoneOrEmail:
			[
				contact.hotline && `điện thoại ${contact.hotline}`,
				contact.email && `email ${contact.email}`,
			]
				.filter(Boolean)
				.join(" hoặc ") || support.label,
	};
	let missing = false;
	const filled = text.replace(
		/\{(name|address|hotline|email|phoneOrEmail)\}/g,
		(_, key: string) => {
			if (!values[key]) missing = true;
			return values[key] ?? "";
		},
	);
	return missing ? null : filled;
}
/**
 * The lab's top bar, word for word (owner 04/11: "theo thiết kế"): "Miễn phí giao từ 498.000 ₫ · Đổi size 7 ngày ·
 * Kiểm hàng khi nhận". The amount uses the site's price format; without a threshold the first promise drops out.
 */
export function topBarLines(threshold?: number | null) {
	return [
		...(threshold ? [`Miễn phí giao từ ${money(threshold)}`] : []),
		"Đổi size 7 ngày",
		"Kiểm hàng khi nhận",
	];
}
/** A paragraph given as a list of strings is a bulleted list. */
export type Paragraph = string | string[];
type Section = { title: string; paragraphs: Paragraph[] };
// Privacy-page cookie paragraph. ANALYTICS_CONSENT=off (owner 31/10, while testing) loads the measuring tools without
// the cookie bar, so the page must not claim it asks first.
const COOKIE_TEXT =
	"Website dùng cookie cần thiết cho phiên đăng nhập và bảo mật, cùng bộ nhớ trình duyệt để giữ giỏ hàng. Chỉ khi bạn bấm “Chấp nhận tất cả”, website mới dùng thêm Google Analytics và Microsoft Clarity để hiểu cách trang được sử dụng, và Meta Pixel để đo hiệu quả quảng cáo trên Facebook, Instagram. Các công cụ này chỉ nhận mã sản phẩm, số lượng, giá trị và mã đơn hàng, không nhận họ tên, số điện thoại, địa chỉ hay email của bạn. Bạn có thể đổi lựa chọn ở “Cài đặt cookie” cuối trang.";
const COOKIE_TEXT_NO_BAR =
	"Website dùng cookie cần thiết cho phiên đăng nhập và bảo mật, cùng bộ nhớ trình duyệt để giữ giỏ hàng. Website cũng dùng Google Analytics và Microsoft Clarity để hiểu cách trang được sử dụng, và Meta Pixel để đo hiệu quả quảng cáo trên Facebook, Instagram. Các công cụ này chỉ nhận mã sản phẩm, số lượng, giá trị và mã đơn hàng, không nhận họ tên, số điện thoại, địa chỉ hay email của bạn. Bạn có thể chặn chúng bằng cài đặt trình duyệt, hoặc liên hệ ELIMAZ để rút lại sự đồng ý.";
/** The payment policy while bank transfers are on: both ways, the transfer, then the owner's cash text without "chỉ COD". */
const qrPolicy = ([cash]: Section[]): Section[] => [
	{
		title: "Hình thức thanh toán",
		paragraphs: [
			"ELIMAZ nhận hai hình thức: chuyển khoản bằng mã QR và thanh toán khi nhận hàng (COD). Đơn flash sale chỉ áp dụng COD.",
		],
	},
	{
		title: "Chuyển khoản QR",
		paragraphs: [
			"Sau khi đặt hàng, bạn quét mã QR bằng app ngân hàng và giữ nguyên số tiền, nội dung chuyển khoản.",
			"ELIMAZ giữ hàng trong thời gian hiện trên màn thanh toán. Quá thời gian này mà chưa nhận đủ tiền, đơn tự hủy.",
			"Nếu bạn chuyển thiếu, chuyển dư hoặc chuyển sau khi đơn đã hủy, ELIMAZ sẽ liên hệ để xử lý hoặc hoàn tiền trong 3 ngày làm việc.",
		],
	},
	{ ...cash, paragraphs: cash.paragraphs.slice(1) },
];
export function policyPage(
	slug: string,
	threshold?: number | null,
	{
		askConsent = true,
		contact = OWNER_CONTACT,
		bankQr = false,
	}: { askConsent?: boolean; contact?: Contact; bankQr?: boolean } = {},
) {
	const page = pages[slug];
	if (!page) return undefined;
	return {
		...page,
		sections: (bankQr && slug === "thanh-toan"
			? qrPolicy(page.sections)
			: page.sections
		).flatMap((s) => {
			const title = withFreeShip(s.title, threshold);
			const text = (p: string) =>
				withFreeShip(
					p === COOKIE_TEXT && !askConsent ? COOKIE_TEXT_NO_BAR : p,
					threshold,
				);
			const paragraphs = s.paragraphs.map((p) => {
				if (!Array.isArray(p)) return text(withContact(p, contact) ?? p);
				const lines = p.flatMap((li) => withContact(li, contact) ?? []);
				return (lines.length ? lines : [support.label]).map(text);
			});
			return title && paragraphs.flat().every((p) => p !== null)
				? [{ title, paragraphs: paragraphs as Paragraph[] }]
				: [];
		}),
	};
}
/**
 * Policy pages: the owner's policy documents (Google Docs, 07/11/2026), word for word except two template slips the
 * owner was told about ("bóng rổ, thể thao" → "thời trang công sở nữ"; "Hàng tốt giá mềm" → "ELIMAZ"). A paragraph
 * given as a list of strings is a bulleted list. The free-shipping section and the cookie and birthday sections are
 * the site's own facts (checkout, cookie bar, birthday gift) kept beside the owner's text.
 */
const CONTACT_LINES = [
	"{name}",
	"Địa chỉ: {address}",
	"Hotline: {hotline}",
	"Email: {email}",
];
export const pages: Record<string, { title: string; sections: Section[] }> = {
	"giao-hang": {
		title: "Chính sách vận chuyển",
		sections: [
			{
				title: "Phạm vi và thời gian giao hàng",
				paragraphs: [
					"Hình thức giao hàng tiêu chuẩn áp dụng cho tất cả khách hàng trên phạm vi toàn quốc trong thời gian 3 - 5 ngày làm việc (không tính thứ 7 - chủ nhật và ngày lễ).",
					"Lưu ý: Thời gian giao hàng dự kiến có thể xê dịch sớm hơn hoặc lâu hơn tùy vào tình hình giao thông, thời tiết cũng như các yếu tố ngoại quan ảnh hưởng đến việc di chuyển của đơn vị vận chuyển từ nơi lấy hàng đến nơi giao hàng.",
				],
			},
			{
				title: "Phí vận chuyển",
				paragraphs: [
					"Mức phí vận chuyển sẽ thay đổi tùy thuộc vào trọng lượng đơn hàng, khoảng cách giữa kho xuất hàng và địa điểm nhận hàng. Mức phí vận chuyển chi tiết sẽ được hiển thị khi đặt hàng.",
				],
			},
			{
				title: "Miễn phí giao hàng từ {freeShip}",
				paragraphs: ["Đơn hàng từ {freeShip} được miễn phí giao hàng."],
			},
			{
				title: "Chứng từ hàng hóa: trách nhiệm của nhà cung cấp",
				paragraphs: [
					"Phân định trách nhiệm của thương nhân, tổ chức cung ứng dịch vụ logistics về cung cấp chứng từ hàng hóa trong quá trình giao nhận.",
					[
						"Cung cấp chứng từ hàng hóa: Nhà cung cấp và thương nhân có trách nhiệm cung cấp đầy đủ và chính xác các chứng từ hàng hóa liên quan bao gồm: hóa đơn bán hàng (nếu có); giấy chứng nhận nguồn gốc, chất lượng, hoặc các giấy phép khác (đối với sản phẩm cần chứng nhận); thông tin chi tiết về hàng hóa (bao gồm mã sản phẩm, số lượng, trọng lượng, và các yêu cầu đóng gói đặc biệt).",
						"Đảm bảo tính xác thực của chứng từ: Mọi thông tin trong các chứng từ phải chính xác, trung thực và hợp lệ theo quy định pháp luật. Nhà cung cấp chịu trách nhiệm trước pháp luật về các giấy tờ được cung cấp.",
						"Cam kết hợp tác với các đối tác giao hàng uy tín, đảm bảo giao hàng nhanh chóng và an toàn.",
						"Theo dõi và cập nhật trạng thái đơn hàng cho khách hàng.",
					],
				],
			},
			{
				title: "Chứng từ hàng hóa: trách nhiệm của đơn vị logistics",
				paragraphs: [
					[
						"Kiểm tra và bảo quản chứng từ hàng hóa: Đơn vị cung ứng dịch vụ logistics có trách nhiệm lưu trữ và bảo quản các chứng từ hàng hóa liên quan trong suốt quá trình vận chuyển.",
						"Cung cấp chứng từ cho khách hàng theo yêu cầu: Trong trường hợp cần thiết, đơn vị logistics sẽ phối hợp với ELIMAZ và nhà cung cấp để cung cấp các chứng từ cho khách hàng nhằm đảm bảo tính minh bạch, xác thực của hàng hóa.",
						"Hỗ trợ xử lý khiếu nại: Nếu có vấn đề phát sinh liên quan đến chứng từ hoặc hàng hóa, đơn vị logistics phối hợp với ELIMAZ và nhà cung cấp để kiểm tra, xử lý và cung cấp thông tin kịp thời cho khách hàng.",
					],
				],
			},
			{
				title: "Khi thất lạc chứng từ",
				paragraphs: [
					"Nếu xảy ra trường hợp thất lạc chứng từ, đơn vị logistics phải thông báo ngay lập tức cho ELIMAZ và nhà cung cấp để tìm giải pháp thay thế.",
					"Trong trường hợp chứng từ không thể phục hồi, nhà cung cấp và ELIMAZ sẽ phối hợp giải quyết và chịu trách nhiệm theo các quy định và hợp đồng đã ký.",
				],
			},
		],
	},
	"doi-san-pham": {
		title: "Chính sách đổi trả & hoàn tiền",
		sections: [
			{
				title: "Đổi trả, bảo hành tại ELIMAZ",
				paragraphs: [
					"Để mang đến trải nghiệm tốt nhất cho khách hàng, ELIMAZ đưa ra một số chính sách phù hợp khi khách hàng có nhu cầu đổi lại sản phẩm. Chúng tôi mong muốn luôn mang lại cho khách hàng những sản phẩm và dịch vụ tốt nhất.",
				],
			},
			{
				title: "1. Điều kiện đổi hàng, bảo hành",
				paragraphs: [
					"ELIMAZ nhận đổi / trả sản phẩm với các quy định sau:",
					[
						"Thời gian đổi hàng và bảo hành trong vòng 7 ngày kể từ ngày nhận hàng.",
						"Sản phẩm chưa qua sử dụng, không bị dơ bẩn, còn nguyên tem mác, hộp / bao bì sản phẩm đi kèm (nếu có).",
						"Sản phẩm được chọn để đổi phải có giá trị cao hơn hoặc bằng sản phẩm đổi. Không hoàn lại tiền thừa trong trường hợp sản phẩm được chọn để đổi có giá trị thấp hơn sản phẩm đổi.",
						"Áp dụng 1 lần đổi / 1 đơn hàng.",
						"Trường hợp có các sự cố kỹ thuật như: đứt chỉ, đứt cúc, xù lông, bạc màu, bẩn, rách sản phẩm.",
						"Sản phẩm bị lỗi do quá trình vận chuyển.",
						"Thu hồi và đổi hàng mới hoàn toàn miễn phí.",
					],
				],
			},
			{
				title: "2. Các trường hợp đổi hàng / không được bảo hành",
				paragraphs: [
					"Về phía ELIMAZ, miễn phí đổi hàng cho khách mua sắm tại ELIMAZ trong trường hợp:",
					[
						"Sản phẩm bị lỗi từ nhà sản xuất.",
						"Giao nhầm hàng, nhầm sản phẩm.",
						"Hư hỏng trong quá trình vận chuyển.",
					],
					"Về phía khách hàng:",
					[
						"Trong trường hợp không thích màu, muốn đổi màu khác / sản phẩm khác, khách hàng vui lòng hỗ trợ 2 chiều phí vận chuyển đổi hàng tại kho ELIMAZ.",
						"Sản phẩm bị bám màu khi giặt chung với sản phẩm khác.",
						"Sản phẩm bị hư hỏng do tác động từ bên ngoài hoặc bị vật nhọn làm rách.",
						"Sản phẩm có dấu hiệu đã qua sửa chữa ở nơi khác.",
					],
				],
			},
			{
				title: "3. Phương thức hoàn trả",
				paragraphs: [
					"Khách hàng có thể liên hệ qua {phoneOrEmail}.",
					"Để phản hồi việc hoàn trả hàng, nếu đủ điều kiện hoàn trả, khách hàng gửi lại sản phẩm về địa chỉ của ELIMAZ, chúng tôi sẽ thực hiện đổi trả cho quý khách hàng.",
					"Trong trường hợp trả hàng hoàn tiền, ELIMAZ thực hiện hoàn tiền lại cho khách hàng bằng phương thức chuyển khoản theo đúng giá trị sản phẩm hoàn trả.",
				],
			},
		],
	},
	"thanh-toan": {
		title: "Chính sách thanh toán",
		sections: [
			{
				title: "Thanh toán khi nhận hàng (COD)",
				paragraphs: [
					"ELIMAZ chỉ chấp nhận phương thức thanh toán khi nhận hàng (COD), không áp dụng phương thức thanh toán chuyển khoản khi mua hàng trên website.",
					"Với thanh toán khi nhận hàng, ELIMAZ sẽ thu tiền khi giao hàng tới cho Quý khách hàng.",
					"Quý khách vui lòng thanh toán trực tiếp tổng tiền đơn hàng (bao gồm phí ship nếu có) cho nhân viên giao hàng khi nhận sản phẩm. Phí ship sẽ được tính / thông báo cho Quý khách hàng khi thực hiện đặt hàng tại website.",
				],
			},
		],
	},
	"chinh-sach-gia": {
		title: "Chính sách giá",
		sections: [
			{
				title: "Giá bán sản phẩm",
				paragraphs: [
					"Giá bán sản phẩm được niêm yết công khai trên website và đã bao gồm thuế GTGT (nếu có), trừ khi có quy định khác.",
					"Giá sản phẩm có thể thay đổi theo từng thời điểm, chương trình khuyến mại hoặc chính sách của nhà cung cấp mà không cần báo trước.",
					"Giá áp dụng đối với đơn hàng là giá tại thời điểm khách hàng hoàn tất đặt hàng và được hệ thống xác nhận.",
					"Chi phí vận chuyển (nếu có) sẽ được hiển thị trước khi khách hàng xác nhận thanh toán.",
				],
			},
		],
	},
	"khieu-nai": {
		title: "Quy trình tiếp nhận & giải quyết khiếu nại",
		sections: [
			{
				title: "Xác nhận đơn hàng",
				paragraphs: [
					"ELIMAZ luôn nỗ lực mang đến trải nghiệm mua sắm và giao nhận an toàn - minh bạch - thuận tiện cho tất cả đơn hàng của Quý khách.",
					"Sau khi đặt hàng thành công trên website elimaz.com.vn, Quý khách sẽ nhận được thông báo xác nhận đơn hàng qua email hoặc điện thoại. Bộ phận chăm sóc khách hàng của ELIMAZ có thể liên hệ trực tiếp để xác nhận thông tin đơn hàng trước khi tiến hành giao hàng.",
				],
			},
			{
				title: "Kênh tiếp nhận phản ánh, khiếu nại",
				paragraphs: [
					"Khách hàng có thể gửi phản ánh, yêu cầu hoặc khiếu nại liên quan đến sản phẩm, đơn hàng và dịch vụ thông qua các kênh sau:",
					[
						"Hotline chăm sóc khách hàng: {hotline}.",
						"Email chăm sóc khách hàng: {email}.",
						"Fanpage Facebook hoặc các kênh liên hệ được công bố trên website (Zalo ELIMAZ).",
					],
				],
			},
			{
				title: "Thời gian giải quyết",
				paragraphs: [
					"Sau khi tiếp nhận thông tin, ELIMAZ sẽ xác nhận trong vòng 24 giờ làm việc và tiến hành kiểm tra, xác minh nội dung. Tùy theo từng trường hợp, thời gian giải quyết khiếu nại từ 03–07 ngày làm việc kể từ khi nhận đủ thông tin và tài liệu liên quan. Trong trường hợp cần thêm thời gian xác minh, ELIMAZ sẽ thông báo cụ thể cho khách hàng.",
				],
			},
		],
	},
	"bao-mat": {
		title: "Chính sách bảo mật",
		sections: [
			{
				title: "1. Mục đích thu thập và sử dụng thông tin cá nhân",
				paragraphs: [
					"Trong giai đoạn đặt hàng, khách hàng sẽ cung cấp cho chúng tôi thông tin cá nhân liên quan: Họ tên, địa chỉ, email kèm các thông tin cần liên hệ khác.",
					"ELIMAZ cam kết bảo mật mọi thông tin của khách hàng khi gửi thông tin cá nhân tới elimaz.com.vn.",
					"Tất cả các thông tin cá nhân liên quan khách hàng gửi tới cho chúng tôi, chỉ sử dụng cho mục đích liên lạc và trao đổi trực tiếp với quý khách trong thời gian phát sinh đơn hàng tại elimaz.com.vn.",
					"Chúng tôi cam kết không trao đổi mua bán thông tin khách hàng vì mục đích thương mại.",
					"Chính sách bảo vệ thông tin người tiêu dùng chỉ áp dụng những thông tin mà quý khách hàng gửi thông tin trên website chính thức elimaz.com.vn của chúng tôi. Mọi thông tin quý khách đăng ký tại những website hoặc những địa chỉ khác đều không thuộc phạm vi hiệu lực của chính sách bảo vệ thông tin người tiêu dùng này.",
				],
			},
			{
				title: "2. Phạm vi sử dụng thông tin",
				paragraphs: [
					[
						"Cung cấp các dịch vụ đến khách hàng.",
						"Liên lạc và giải quyết đối với khách hàng trong những trường hợp đặc biệt.",
						"Không sử dụng thông tin cá nhân của khách hàng ngoài mục đích xác nhận và liên hệ khi khách hàng có nhu cầu mua sản phẩm của chúng tôi.",
					],
				],
			},
			{
				title: "3. Thời gian lưu trữ thông tin",
				paragraphs: [
					"Dữ liệu cá nhân của thành viên sẽ được lưu trữ cho đến khi có yêu cầu ban quản trị hủy bỏ. Còn lại trong mọi trường hợp thông tin cá nhân thành viên sẽ được bảo mật trên máy chủ của chúng tôi.",
				],
			},
			{
				title: "4. Những người hoặc tổ chức có thể được tiếp cận với thông tin",
				paragraphs: [
					"Những thông tin thu thập của thành viên sẽ được ban quản trị tiếp cận, khách hàng và các cơ quan chức năng khi có yêu cầu.",
				],
			},
			{
				title: "5. Địa chỉ của đơn vị thu thập và quản lý thông tin",
				paragraphs: [CONTACT_LINES],
			},
			{
				title:
					"6. Phương thức và công cụ để người tiêu dùng tiếp cận và chỉnh sửa dữ liệu cá nhân",
				paragraphs: [
					"Khách hàng có quyền tự kiểm tra, cập nhật, điều chỉnh hoặc hủy bỏ thông tin cá nhân của mình bằng cách liên hệ với ban quản trị website thực hiện việc này.",
					"Khách hàng có quyền gửi khiếu nại về nội dung bảo mật thông tin đề nghị liên hệ Ban quản trị của website. Khi tiếp nhận những phản hồi này, chúng tôi sẽ xác nhận lại thông tin, trường hợp đúng như phản ánh của khách hàng tùy theo mức độ, chúng tôi sẽ có những biện pháp xử lý kịp thời.",
				],
			},
			{
				title:
					"7. Cơ chế tiếp nhận và giải quyết khiếu nại liên quan đến thông tin cá nhân",
				paragraphs: [
					"Thông tin cá nhân của khách hàng được cam kết bảo mật tuyệt đối theo chính sách bảo vệ thông tin cá nhân. Việc thu thập và sử dụng thông tin của mỗi khách hàng chỉ được thực hiện khi có sự đồng ý của khách hàng đó trừ những trường hợp pháp luật có quy định khác.",
					"Không sử dụng, không chuyển giao, cung cấp hay tiết lộ cho bên thứ 3 nào về thông tin cá nhân của khách hàng khi không có sự cho phép đồng ý từ khách hàng.",
					"Trong trường hợp máy chủ lưu trữ thông tin bị hacker tấn công dẫn đến mất mát dữ liệu cá nhân khách hàng, chúng tôi sẽ có trách nhiệm thông báo vụ việc cho cơ quan chức năng điều tra xử lý kịp thời và thông báo cho khách hàng được biết.",
					"Bảo mật tuyệt đối mọi thông tin giao dịch trực tuyến của khách hàng bao gồm thông tin hóa đơn kế toán chứng từ số hóa.",
					"Ban quản lý yêu cầu các cá nhân khi đăng ký/mua hàng phải cung cấp đầy đủ thông tin cá nhân có liên quan như: Họ và tên, địa chỉ liên lạc, email, điện thoại,…, và chịu trách nhiệm về tính pháp lý của những thông tin trên. Ban quản lý không chịu trách nhiệm cũng như không giải quyết mọi khiếu nại có liên quan đến quyền lợi của thành viên đó nếu xét thấy tất cả thông tin cá nhân của thành viên đó cung cấp khi đăng ký ban đầu là không chính xác.",
					"Khi phát hiện thông tin cá nhân của mình bị sử dụng sai mục đích hoặc phạm vi đã thông báo, thành viên có thể cung cấp các thông tin, chứng cứ liên quan đến việc này theo địa chỉ:",
					CONTACT_LINES,
				],
			},
			{
				title: "8. Cookie và lưu trữ trên trình duyệt",
				paragraphs: [COOKIE_TEXT],
			},
			{
				title: "9. Quà sinh nhật (không bắt buộc)",
				paragraphs: [
					"Sau khi đặt hàng, nếu bạn chọn nhận quà, ELIMAZ lưu ngày và tháng sinh (không lưu năm) cùng số điện thoại và email của đơn, chỉ để gửi mã quà sinh nhật qua Zalo hoặc email bạn chọn. Bạn bỏ nhận bất cứ lúc nào bằng liên kết trong tin hoặc nhắn Zalo ELIMAZ.",
				],
			},
		],
	},
	"dieu-khoan": {
		title: "Điều khoản sử dụng",
		sections: [
			{
				title: "Chấp thuận điều khoản",
				paragraphs: [
					"Chào mừng Quý khách đến với website, thuộc sở hữu và vận hành bởi ELIMAZ (sau đây gọi là “ELIMAZ”, “chúng tôi” hoặc “Cửa hàng”).",
					"Khi truy cập, sử dụng website hoặc thực hiện giao dịch mua sắm tại elimaz.com.vn, Quý khách xác nhận đã đọc, hiểu và đồng ý tuân thủ các Điều khoản sử dụng dịch vụ dưới đây. Nếu Quý khách không đồng ý với bất kỳ nội dung nào của Điều khoản này, vui lòng ngừng sử dụng website.",
					"ELIMAZ có quyền sửa đổi, bổ sung hoặc cập nhật Điều khoản sử dụng dịch vụ nhằm phù hợp với hoạt động kinh doanh và quy định của pháp luật hiện hành. Mọi thay đổi sẽ có hiệu lực kể từ thời điểm được đăng tải trên website, trừ trường hợp có quy định khác. Việc Quý khách tiếp tục sử dụng website sau khi các thay đổi được công bố đồng nghĩa với việc Quý khách chấp nhận các điều khoản đã được cập nhật.",
					"Quý khách vui lòng kiểm tra định kỳ Điều khoản sử dụng dịch vụ để cập nhật những thay đổi mới nhất.",
				],
			},
			{
				title: "1. Hướng dẫn sử dụng website",
				paragraphs: [
					"Website elimaz.com.vn được xây dựng nhằm giới thiệu thương hiệu, cung cấp thông tin và kinh doanh các sản phẩm thời trang công sở nữ và các sản phẩm khác do ELIMAZ cung cấp.",
					"Khi sử dụng website, Quý khách cam kết:",
					[
						"Từ đủ 18 tuổi hoặc truy cập, sử dụng website dưới sự đồng ý và giám sát của cha mẹ hoặc người giám hộ hợp pháp.",
						"Có đầy đủ năng lực hành vi dân sự theo quy định của pháp luật Việt Nam để thực hiện các giao dịch mua bán.",
						"Cung cấp thông tin chính xác, đầy đủ và trung thực khi đăng ký tài khoản, đặt hàng hoặc sử dụng các dịch vụ trên website.",
						"Không sử dụng website vào các mục đích trái pháp luật, gian lận thương mại, gây ảnh hưởng đến hoạt động của website hoặc xâm phạm quyền và lợi ích hợp pháp của ELIMAZ và bên thứ ba.",
						"Không thực hiện các hành vi can thiệp, phá hoại, truy cập trái phép hoặc gây ảnh hưởng đến hệ thống, dữ liệu và hoạt động bình thường của website.",
					],
					"ELIMAZ có quyền từ chối cung cấp dịch vụ, hủy đơn hàng hoặc tạm ngừng quyền truy cập của người dùng trong trường hợp phát hiện hành vi vi phạm Điều khoản sử dụng dịch vụ hoặc quy định của pháp luật.",
				],
			},
			{
				title: "2. Quyền và nghĩa vụ của ELIMAZ",
				paragraphs: [
					"2.1. Quyền của ELIMAZ. ELIMAZ có quyền:",
					[
						"Yêu cầu Quý khách cung cấp đầy đủ, chính xác các thông tin cần thiết để tiếp nhận, xác nhận và thực hiện đơn hàng.",
						"Xác nhận lại thông tin đơn hàng, sản phẩm, số lượng, giá trị đơn hàng, phí vận chuyển, thời gian giao hàng và các yêu cầu liên quan trước khi thực hiện đơn hàng.",
						"Yêu cầu Quý khách thanh toán hoặc đặt cọc theo phương thức và thời hạn đã được thông báo, thống nhất.",
						"Từ chối hoặc hủy đơn hàng trong trường hợp thông tin cung cấp không đầy đủ, không chính xác, không thể liên hệ để xác nhận đơn hàng hoặc Quý khách không thực hiện nghĩa vụ thanh toán theo thỏa thuận.",
						"Từ chối hoặc tạm ngừng cung cấp dịch vụ đối với các trường hợp có dấu hiệu gian lận, giả mạo thông tin hoặc vi phạm Điều khoản sử dụng dịch vụ.",
						"Điều chỉnh thông tin sản phẩm, giá bán, chương trình khuyến mãi, phương thức cung cấp dịch vụ và các nội dung khác trên website theo từng thời điểm.",
						"Thực hiện các biện pháp cần thiết để bảo vệ quyền lợi hợp pháp của ELIMAZ và đảm bảo website hoạt động ổn định, an toàn.",
					],
					"2.2. Nghĩa vụ của ELIMAZ. ELIMAZ có nghĩa vụ:",
					[
						"Cung cấp thông tin về sản phẩm, giá bán, tình trạng sản phẩm và các chính sách liên quan một cách rõ ràng để Quý khách có cơ sở lựa chọn và đặt hàng.",
						"Tiếp nhận và xác nhận đơn hàng trong thời gian hợp lý.",
						"Cung cấp sản phẩm đúng với thông tin đã được hai bên xác nhận trong phạm vi điều kiện thực tế.",
						"Đảm bảo chất lượng sản phẩm theo tiêu chuẩn công bố của ELIMAZ và phù hợp với đặc tính của từng sản phẩm.",
						"Giao sản phẩm theo thông tin và thời gian đã được xác nhận với Quý khách, trừ trường hợp phát sinh sự kiện bất khả kháng hoặc các nguyên nhân khách quan ngoài khả năng kiểm soát.",
						"Thông báo cho Quý khách trong trường hợp có thay đổi đáng kể liên quan đến sản phẩm, đơn hàng hoặc thời gian giao hàng.",
						"Bảo mật thông tin của Quý khách theo Chính sách bảo mật được công bố trên website.",
						"Tiếp nhận và xử lý các yêu cầu, phản hồi, khiếu nại của Quý khách liên quan đến sản phẩm và dịch vụ theo các chính sách của ELIMAZ.",
					],
				],
			},
			{
				title: "3. Quyền và nghĩa vụ của Quý khách",
				paragraphs: [
					"3.1. Quyền của Quý khách. Quý khách có quyền:",
					[
						"Được cung cấp thông tin về sản phẩm, giá bán, tình trạng hàng hóa, phí vận chuyển, phương thức thanh toán và các chính sách liên quan trước khi quyết định đặt hàng.",
						"Lựa chọn sản phẩm, số lượng, kích thước, mẫu mã, thời gian giao hàng và các yêu cầu phù hợp với khả năng đáp ứng của ELIMAZ.",
						"Được xác nhận lại các thông tin cơ bản của đơn hàng trước khi đơn hàng được thực hiện.",
						"Được nhận sản phẩm theo nội dung đã được hai bên xác nhận.",
						"Được thông báo trong trường hợp có thay đổi liên quan đến đơn hàng có thể ảnh hưởng đến sản phẩm hoặc thời gian giao hàng.",
						"Yêu cầu hỗ trợ đổi, trả hoặc hoàn tiền trong trường hợp đơn hàng đáp ứng các điều kiện được quy định tại Chính sách đổi trả của ELIMAZ.",
						"Gửi phản hồi, khiếu nại và yêu cầu ELIMAZ hỗ trợ giải quyết các vấn đề phát sinh liên quan đến đơn hàng.",
					],
					"3.2. Nghĩa vụ của Quý khách. Quý khách có nghĩa vụ:",
					[
						"Cung cấp đầy đủ, chính xác và trung thực các thông tin cần thiết khi đặt hàng, đặc biệt là họ tên, số điện thoại, địa chỉ và thông tin nhận hàng.",
						"Kiểm tra kỹ thông tin sản phẩm, số lượng, kích thước, mẫu mã và đơn hàng trước khi xác nhận.",
						"Phối hợp với ELIMAZ trong quá trình xác nhận đơn hàng và thực hiện các yêu cầu liên quan.",
						"Cung cấp địa chỉ nhận hàng chính xác và phối hợp nhận hàng theo thông tin đã đăng ký.",
						"Thanh toán đầy đủ giá trị đơn hàng và các khoản phí phát sinh hợp lệ đã được thông báo, xác nhận.",
						"Kiểm tra sản phẩm khi nhận hàng và thông báo cho ELIMAZ trong thời gian sớm nhất nếu phát hiện sản phẩm bị lỗi, hư hỏng, sai mẫu mã hoặc không đúng với đơn hàng.",
						"Không sử dụng website để thực hiện các hành vi vi phạm pháp luật, gian lận, phá hoại hệ thống hoặc xâm phạm quyền và lợi ích hợp pháp của ELIMAZ và bên thứ ba.",
					],
				],
			},
			{
				title: "4. Quy định về đặt hàng và giao dịch",
				paragraphs: [
					"Đơn hàng được xem là xác nhận sau khi ELIMAZ đã tiếp nhận và xác nhận các thông tin cần thiết với Quý khách.",
					"Thông tin về sản phẩm, bao gồm hình ảnh, màu sắc, kích thước, thông số kỹ thuật hoặc các đặc điểm khác, có thể có sai khác nhỏ so với sản phẩm thực tế do điều kiện hiển thị của thiết bị, màn hình hoặc đặc tính của từng sản phẩm.",
					"Đối với các sản phẩm có nhiều lựa chọn về kích thước, màu sắc, mẫu mã hoặc phiên bản, Quý khách có trách nhiệm kiểm tra và lựa chọn đúng thông tin trước khi xác nhận đơn hàng.",
					"Trong trường hợp sản phẩm hết hàng hoặc không thể cung cấp đúng theo đơn hàng, ELIMAZ có thể đề xuất sản phẩm hoặc phương án thay thế phù hợp và thông báo cho Quý khách trước khi thực hiện.",
					"Giá bán, chương trình khuyến mại và các chính sách liên quan có thể được ELIMAZ điều chỉnh theo từng thời điểm. Giá áp dụng cho đơn hàng là giá được xác nhận tại thời điểm đặt hàng/xác nhận đơn hàng, trừ khi có thỏa thuận khác.",
					"Thời gian giao hàng có thể thay đổi do điều kiện thời tiết, giao thông, đơn vị vận chuyển, các dịp lễ, Tết hoặc các nguyên nhân khách quan khác. ELIMAZ sẽ chủ động thông báo và phối hợp với Quý khách để xử lý khi phát sinh vấn đề.",
				],
			},
			{
				title: "5. Giải quyết khiếu nại và tranh chấp",
				paragraphs: [
					"Mọi phản hồi hoặc khiếu nại liên quan đến sản phẩm, dịch vụ và đơn hàng sẽ được ELIMAZ tiếp nhận và xử lý trên tinh thần thiện chí, hợp tác và bảo vệ quyền lợi hợp pháp của các bên.",
					"Khi phát sinh vấn đề liên quan đến đơn hàng, Quý khách vui lòng cung cấp các thông tin cần thiết như mã đơn hàng, hình ảnh hoặc video sản phẩm và nội dung cần hỗ trợ để ELIMAZ có cơ sở kiểm tra, xử lý.",
					"Trong trường hợp phát sinh tranh chấp, các bên ưu tiên giải quyết bằng phương thức thương lượng và hòa giải.",
					"Nếu không thể giải quyết bằng thương lượng, tranh chấp sẽ được giải quyết theo quy định của pháp luật Việt Nam.",
				],
			},
			{
				title: "6. Điều khoản chung",
				paragraphs: [
					"Các nội dung chưa được quy định tại Điều khoản sử dụng dịch vụ này sẽ được thực hiện theo các chính sách liên quan của ELIMAZ và quy định pháp luật hiện hành.",
					"ELIMAZ có quyền cập nhật, sửa đổi hoặc bổ sung Điều khoản sử dụng dịch vụ khi cần thiết. Nội dung cập nhật sẽ được công bố trên website và có hiệu lực kể từ thời điểm được đăng tải, trừ trường hợp có quy định khác.",
					"Việc Quý khách tiếp tục truy cập, sử dụng website hoặc thực hiện giao dịch sau khi Điều khoản được cập nhật đồng nghĩa với việc Quý khách đã đọc, hiểu và đồng ý với nội dung thay đổi.",
					"Nếu bất kỳ điều khoản nào bị xác định là không hợp lệ hoặc không thể thực thi theo quy định pháp luật, các nội dung còn lại của Điều khoản vẫn giữ nguyên hiệu lực.",
					"Điều khoản sử dụng dịch vụ này được điều chỉnh và giải thích theo pháp luật Việt Nam.",
				],
			},
		],
	},
};
/** Answers that change while bank transfers are on. */
const QR_FAQ: Record<string, string> = {
	"Website đã thu tiền chưa?":
		"Nếu chọn chuyển khoản QR, bạn thanh toán ngay sau khi đặt và trang tự báo khi ELIMAZ nhận được tiền. Nếu chọn COD, bạn trả tiền khi nhận hàng.",
};
export const faqRows = (group: string, bankQr: boolean) =>
	faq[group].map(
		([q, a]) => [q, (bankQr && QR_FAQ[q]) || a] as [string, string],
	);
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
		["Hỗ trợ lúc nào?", "{hours} qua Zalo ELIMAZ."],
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
			"Tên, logo ELIMAZ, ảnh sản phẩm và nội dung trên website thuộc về ELIMAZ (Hộ kinh doanh Hoàng Thị Lan Phương).",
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
};
