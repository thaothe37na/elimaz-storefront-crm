"use client";
import Image from "next/image";
import { useState } from "react";
import { departmentOf } from "../features/catalog/departments";
import { sizeChartFor } from "../features/catalog/size-charts";
import { sortSizes } from "../features/catalog/sizes";
import type { PublicProduct } from "../features/commerce/contracts";
import { support } from "../features/content/config";
import { contentFor } from "../features/content/products";
import { SizeChartTable } from "./SizeChartTable";
export function measurementSteps(category: string) {
	const kind = departmentOf(category)?.key;
	const rows =
		kind === "shirts" || kind === "vest"
			? ["Dài áo", "Ngang vai", "Vòng ngực", "Dài tay"]
			: kind === "trousers" || kind === "shorts" || kind === "skirts"
				? ["Vòng eo", "Vòng hông", kind === "skirts" ? "Dài váy" : "Dài quần"]
				: ["Vòng ngực", "Vòng eo", "Vòng hông"];
	return rows.map((title) => ({
		title,
		copy:
			title === "Dài áo"
				? "Trải phẳng áo, đo từ điểm vai đến gấu theo vị trí ghi trên bảng của mẫu."
				: title === "Dài tay"
					? "Trải phẳng tay áo, đo từ đường nối vai đến hết cổ tay."
					: title === "Dài quần" || title === "Dài váy"
						? "Trải phẳng trang phục, đo từ mép trên cạp đến gấu theo vị trí ghi trên bảng của mẫu."
						: title === "Ngang vai"
							? "Đo giữa hai đường nối vai khi trải phẳng áo."
							: `Trải phẳng trang phục, đo ngang phần ${title.includes("eo") ? "cạp eo" : title.includes("hông") ? "hông rộng nhất" : "ngực dưới nách"} rồi nhân hai nếu bảng ghi số đo vòng.`,
	}));
}
export function SizeGuide({
	product,
	category,
	color,
	onClose,
}: {
	product: PublicProduct;
	category: string;
	color: string;
	onClose: () => void;
}) {
	const [tab, setTab] = useState<"measure" | "how">("measure");
	const photo = product.galleryByColor[color]?.[0],
		sizes = sortSizes(product.variants.map((v) => v.size)),
		steps = measurementSteps(category),
		measured = contentFor(product.code)?.measurements,
		// No model-specific table yet: the shop's chart for the department (body measurements) is shown instead.
		chart = measured ? undefined : sizeChartFor(category);
	return (
		<div className="size-guide">
			<div className="size-product-context">
				{photo && <Image src={photo.url} alt="" width={64} height={85} />}
				<div>
					<strong>{product.name}</strong>
					<small>{product.code ?? category} · Đơn vị cm</small>
				</div>
			</div>
			<div className="size-guide-tabs" aria-label="Nội dung hướng dẫn">
				{[
					["measure", "Thông số theo mẫu"],
					["how", "Cách đo"],
				].map(([id, label]) => (
					<button
						key={id}
						type="button"
						aria-pressed={tab === id}
						onClick={() => setTab(id as typeof tab)}
					>
						{label}
					</button>
				))}
			</div>
			{tab === "measure" && chart ? (
				<>
					<SizeChartTable chart={chart} />
					<p className="size-guide-note">
						Bảng size theo số đo cơ thể của bạn. Nằm giữa hai size, hoặc chưa
						chắc chắn? Nhờ ELIMAZ tư vấn theo đúng mẫu này.
					</p>
				</>
			) : tab === "measure" ? (
				<>
					{!measured && (
						<div className="size-guide-pending">
							<h3>Thông số của mẫu đang được cập nhật</h3>
							<p>
								ELIMAZ tư vấn theo sản phẩm {product.code ?? product.name}. Các
								dấu — bên dưới là thông số chưa có, không phải số đo bằng 0.
							</p>
						</div>
					)}
					{sizes.length > 0 && (
						<div className="size-table-scroll">
							<table>
								<caption>
									Thông số {category.toLowerCase()}
									{product.code ? " · " + product.code : ""}
								</caption>
								<thead>
									<tr>
										<th scope="col">Vị trí đo</th>
										{sizes.map((size) => (
											<th scope="col" key={size}>
												{size}
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{steps.map((step) => (
										<tr key={step.title}>
											<th scope="row">{step.title}</th>
											{sizes.map((size) => {
												const value = measured?.[step.title]?.[size];
												return value ? (
													<td key={size}>{value}</td>
												) : (
													<td key={size} aria-label="Chưa có thông số">
														—
													</td>
												);
											})}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
					<p className="size-guide-note">
						Không dùng số đo của mẫu khác để chọn size. Số đo trang phục và số
						đo cơ thể là hai thông tin khác nhau.
					</p>
				</>
			) : (
				<>
					<div className="measurement-steps">
						{steps.map((step, index) => (
							<section key={step.title}>
								<span>0{index + 1}</span>
								<div>
									<h3>{step.title}</h3>
									<p>{step.copy}</p>
								</div>
							</section>
						))}
					</div>
					<p className="size-guide-note">
						Hướng dẫn này dùng để đo trang phục trải phẳng, không phải số đo cơ
						thể. Ưu tiên vị trí và cách đo được ghi trên bảng của đúng mẫu;
						không tự quy đổi nếu chưa rõ.
					</p>
				</>
			)}
			<a
				className="button secondary"
				href={support.zalo}
				target="_blank"
				rel="noopener noreferrer"
			>
				Nhờ ELIMAZ tư vấn mẫu này
			</a>
			<button type="button" className="button" onClick={onClose}>
				Quay lại chọn kích cỡ
			</button>
		</div>
	);
}
