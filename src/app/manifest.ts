import type { MetadataRoute } from "next";
// "Add to home screen": brand name, colours and the "E" icon in the logo font (also the tab icon; owner 28/10 dropped the M monogram).
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "ELIMAZ · Thời trang công sở nữ",
		short_name: "ELIMAZ",
		description:
			"Thời trang công sở nữ ELIMAZ: sơ mi, chân váy, quần thanh lịch mỗi ngày.",
		start_url: "/",
		display: "standalone",
		background_color: "#ffffff",
		theme_color: "#ffffff",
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
