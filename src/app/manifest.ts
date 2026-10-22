import type { MetadataRoute } from "next";
// "Add to home screen": brand name, colours and the E monogram (also used for the tab icon).
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "ELIMAZ · Thời trang công sở nữ",
		short_name: "ELIMAZ",
		description:
			"Thời trang công sở nữ ELIMAZ: sơ mi, chân váy, quần thanh lịch mỗi ngày.",
		start_url: "/",
		display: "standalone",
		background_color: "#f5f1ed",
		theme_color: "#6b4f3f",
		lang: "vi",
		icons: [
			{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
			{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
			{
				src: "/icons/maskable-512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
		],
	};
}
