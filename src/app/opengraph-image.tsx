import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// Share card for links pasted into Zalo/Facebook/Messenger. Generated at build time (static), so it costs nothing per request.
export const alt = "ELIMAZ · Thời trang công sở nữ thanh lịch";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const root = process.cwd();
const font = (pkg: string, file: string) =>
	readFile(join(root, "node_modules/@fontsource", pkg, "files", file));
const photo = async (name: string) =>
	`data:image/jpeg;base64,${(await readFile(join(root, "public/media/fixture", name))).toString("base64")}`;

export default async function Image() {
	const [playfair, playfairVi, montserrat, montserratVi, left, right] =
		await Promise.all([
			font("playfair-display", "playfair-display-latin-400-normal.woff"),
			font("playfair-display", "playfair-display-vietnamese-400-normal.woff"),
			font("montserrat", "montserrat-latin-500-normal.woff"),
			font("montserrat", "montserrat-vietnamese-500-normal.woff"),
			photo("product-2.jpg"),
			photo("product-1.jpg"),
		]);
	// Photos are cropped from the top so the product-code label in the corner stays out of frame.
	const tile = (src: string) => (
		<div
			style={{
				display: "flex",
				position: "relative",
				width: 300,
				height: 630,
				overflow: "hidden",
			}}
		>
			<img
				src={src}
				alt=""
				width={570}
				height={760}
				style={{ position: "absolute", top: -112, left: -135 }}
			/>
		</div>
	);
	return new ImageResponse(
		<div
			style={{
				display: "flex",
				width: "100%",
				height: "100%",
				background: "#f5f1ed",
				color: "#2b211b",
			}}
		>
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					justifyContent: "space-between",
					width: 600,
					padding: "64px 64px 56px",
				}}
			>
				<div
					style={{
						display: "flex",
						fontFamily: "Montserrat",
						fontSize: 20,
						letterSpacing: 6,
						color: "#6b4f3f",
					}}
				>
					THỜI TRANG CÔNG SỞ NỮ
				</div>
				<div style={{ display: "flex", flexDirection: "column" }}>
					<div
						style={{
							display: "flex",
							fontFamily: "Playfair",
							fontSize: 124,
							letterSpacing: 4,
							lineHeight: 1,
						}}
					>
						ELIMAZ
					</div>
					<div
						style={{
							display: "flex",
							width: 72,
							height: 2,
							background: "#6b4f3f",
							margin: "30px 0 26px",
						}}
					/>
					<div
						style={{
							display: "flex",
							fontFamily: "Playfair",
							fontSize: 40,
							lineHeight: 1.25,
						}}
					>
						Thanh lịch mỗi ngày
					</div>
				</div>
				<div
					style={{
						display: "flex",
						fontFamily: "Montserrat",
						fontSize: 22,
						color: "#70665f",
					}}
				>
					elimaz.com · Giao hàng toàn quốc
				</div>
			</div>
			{tile(left)}
			{tile(right)}
		</div>,
		{
			...size,
			fonts: [
				{ name: "Playfair", data: playfair, weight: 400, style: "normal" },
				{ name: "Playfair", data: playfairVi, weight: 400, style: "normal" },
				{ name: "Montserrat", data: montserrat, weight: 500, style: "normal" },
				{
					name: "Montserrat",
					data: montserratVi,
					weight: 500,
					style: "normal",
				},
			],
		},
	);
}
