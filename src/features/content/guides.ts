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
		summary:
			"Đo trang phục trải phẳng và đối chiếu bảng thông số của đúng mẫu trước khi đặt.",
		sections: [
			{
				title: "Đo trang phục, không phải số đo cơ thể",
				paragraphs: [
					"Bảng thông số ELIMAZ ghi số đo của trang phục khi trải phẳng. Số đo cơ thể và số đo trang phục là hai thông tin khác nhau; không quy đổi nếu chưa rõ.",
				],
			},
			{
				title: "Áo",
				paragraphs: [
					"Dài áo: trải phẳng áo, đo từ điểm vai đến gấu. Ngang vai: đo giữa hai đường nối vai. Vòng ngực: đo ngang phần ngực dưới nách rồi nhân hai nếu bảng ghi số đo vòng. Dài tay: đo từ đường nối vai đến hết cổ tay.",
				],
			},
			{
				title: "Quần và chân váy",
				paragraphs: [
					"Vòng eo: đo ngang phần cạp rồi nhân hai. Vòng hông: đo ngang phần hông rộng nhất rồi nhân hai. Dài quần/váy: đo từ mép trên cạp đến gấu.",
				],
			},
			{
				title: "Chưa chắc size?",
				paragraphs: [
					"Mỗi mẫu có phom riêng, không dùng bảng của mẫu khác. Nhắn ELIMAZ qua Zalo hoặc gọi 0868 009 696 để được tư vấn theo đúng sản phẩm.",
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
		related: [{ label: "Xem các gợi ý kết hợp", href: "/bo-suu-tap" }],
	},
];
