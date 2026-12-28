"use client";
import { useState } from "react";
import { departmentOf } from "../features/catalog/departments";
import { sizeChartFor } from "../features/catalog/size-charts";
import { sortSizes } from "../features/catalog/sizes";
import type { PublicProduct } from "../features/commerce/contracts";
import { contentFor } from "../features/content/products";
import { Icon } from "./lab/Icon";
import { SizeChartTable } from "./SizeChartTable";
import { useSupport } from "./SupportContext";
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
	onClose,
}: {
	product: PublicProduct;
	category: string;
	onClose: () => void;
}) {
	const support = useSupport();
	const [tab, setTab] = useState<"measure" | "how">("measure");
	const sizes = sortSizes(product.variants.map((v) => v.size)),
		steps = measurementSteps(category),
		measured = contentFor(product.code)?.measurements,
		// No model-specific table yet: the shop's chart for the department (body measurements) is shown instead.
		chart = measured ? undefined : sizeChartFor(category);
	// Lab size sheet: the two tabs, the table (or the measuring steps), a note, then help and "back to sizes".
	return (
		<>
			<div className="seg2" aria-label="Nội dung hướng dẫn">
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
			<p className="muted sm size-product-context">
				{product.name} · {product.code ?? category} · Đơn vị cm
			</p>
			{tab === "measure" && chart ? (
				<>
					<SizeChartTable chart={chart} />
					<p className="muted sm">
						Bảng size theo số đo cơ thể của bạn. Nằm giữa hai size, hoặc chưa
						chắc chắn? Nhờ ELIMAZ tư vấn theo đúng mẫu này.
					</p>
				</>
			) : tab === "measure" ? (
				<>
					{!measured && (
						<div className="warnbox">
							<Icon name="info" />
							<span>
								<b>Thông số của mẫu đang được cập nhật.</b> ELIMAZ tư vấn theo
								sản phẩm {product.code ?? product.name}. Các dấu — bên dưới là
								thông số chưa có, không phải số đo bằng 0.
							</span>
						</div>
					)}
					{sizes.length > 0 && (
						<div className="tblx">
							<table className="stbl">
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
					<p className="muted sm">
						Không dùng số đo của mẫu khác để chọn size. Số đo trang phục và số
						đo cơ thể là hai thông tin khác nhau.
					</p>
				</>
			) : (
				<>
					<ol className="howto">
						{steps.map((step) => (
							<li key={step.title}>
								<h3>{step.title}</h3>
								{step.copy}
							</li>
						))}
					</ol>
					<p className="muted sm">
						Hướng dẫn này dùng để đo trang phục trải phẳng, không phải số đo cơ
						thể. Ưu tiên vị trí và cách đo được ghi trên bảng của đúng mẫu;
						không tự quy đổi nếu chưa rõ.
					</p>
				</>
			)}
			<div className="sh-acts">
				<a
					className="btn btn-line"
					href={support.zalo}
					target="_blank"
					rel="noopener noreferrer"
				>
					<Icon name="chat" /> Nhờ ELIMAZ tư vấn mẫu này
				</a>
				<button type="button" className="btn btn-dark" onClick={onClose}>
					Quay lại chọn kích cỡ
				</button>
			</div>
		</>
	);
}
