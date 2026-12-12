/**
 * Cẩm nang (spec 22/Q02): built only from content already approved for the site
 * (size guide steps, policy wording, approved styling suggestions). No copied competitor text.
 */
export type Guide = {
	slug: string;
	title: string;
	summary: string;
	sections: { title: string; paragraphs: string[] }[];
	related: { label: string; href: string }[];
};
export const guides: Guide[] = [
	{
		slug: "cach-chon-size",
		title: "Cách chọn size theo từng mẫu",
		// 07/11 audit G4-11: the article said ELIMAZ charts give garment measurements laid flat, but the shop's charts
		// (features/catalog/size-charts.ts, owner 24/10) describe the body. Rewritten to match them; no new numbers.
		summary:
			"Bảng size ELIMAZ theo số đo cơ thể: vòng eo cho quần và chân váy, cân nặng cho áo sơ mi, chiều cao và cân nặng cho set bộ.",
		sections: [
			{
				title: "Bảng size theo số đo cơ thể",
				paragraphs: [
					"Bảng size mở từ nút “Hướng dẫn chọn size” ở mỗi trang sản phẩm ghi số đo cơ thể, không phải số đo của trang phục trải phẳng. Mẫu nào có bảng thông số riêng thì dùng bảng của mẫu đó.",
				],
			},
			{
				title: "Quần và chân váy",
				paragraphs: [
					"Đo vòng eo ở vị trí trên rốn 5 cm, thước vừa sát người, không siết. Đối chiếu với cột “Vòng eo” trong bảng.",
				],
			},
			{
				title: "Áo sơ mi",
				paragraphs: ["Chọn theo cân nặng trong bảng size áo sơ mi."],
			},
			{
				title: "Set bộ",
				paragraphs: [
					"Chọn theo chiều cao và cân nặng trong bảng của từng mẫu set.",
				],
			},
			{
				title: "Chưa chắc size?",
				paragraphs: [
					"Mỗi mẫu có phom riêng, không dùng bảng của mẫu khác. Nhắn Zalo ELIMAZ để được tư vấn theo đúng sản phẩm.",
				],
			},
		],
		related: [
			{ label: "Trang chọn kích cỡ", href: "/thong-tin/chon-kich-co" },
			{ label: "Đổi sản phẩm trong 7 ngày", href: "/thong-tin/doi-san-pham" },
		],
	},
	{
		slug: "bao-quan-trang-phuc",
		title: "Bảo quản trang phục công sở",
		summary:
			"Làm theo nhãn hướng dẫn trên từng sản phẩm để giữ phom dáng và màu sắc.",
		sections: [
			{
				title: "Đọc nhãn trước khi giặt",
				paragraphs: [
					"Mỗi chất liệu có cách giặt, nhiệt độ và cách là khác nhau. Ưu tiên ký hiệu trên nhãn của sản phẩm; thông tin chất liệu từng mẫu được cập nhật tại trang sản phẩm.",
				],
			},
			{
				title: "Giữ tem nhãn khi chưa chắc chắn",
				paragraphs: [
					"Nếu có thể cần đổi size, hãy giữ nguyên tem nhãn và chưa giặt sản phẩm. Điều kiện đổi: còn tem nhãn, chưa sử dụng, chưa giặt hoặc chỉnh sửa.",
				],
			},
		],
		related: [
			{ label: "Điều kiện đổi sản phẩm", href: "/thong-tin/doi-san-pham" },
		],
	},
	{
		slug: "goi-y-phoi-do-cong-so",
		title: "Gợi ý phối đồ công sở",
		summary:
			"Ba nhóm gợi ý từ danh mục hiện có: sơ mi cùng chân váy, gam màu nhẹ, nét thanh lịch thường ngày.",
		sections: [
			{
				title: "Công sở mỗi ngày",
				paragraphs: [
					"Sơ mi cổ đức kết hợp chân váy chữ A cho những ngày cần chỉn chu. Chọn màu và kích cỡ riêng ở từng sản phẩm.",
				],
			},
			{
				title: "Gam màu nhẹ nhàng",
				paragraphs: [
					"Sơ mi cổ sen màu be cùng quần suông cho tổng thể nhẹ nhàng, dễ mặc.",
				],
			},
			{
				title: "Nét thanh lịch thường ngày",
				paragraphs: [
					"Sơ mi cổ đức màu nâu với chân váy dáng dài cạp cao cho những buổi gặp gỡ sau giờ làm.",
				],
			},
		],
		related: [{ label: "Xem sản phẩm", href: "/san-pham" }],
	},
];
