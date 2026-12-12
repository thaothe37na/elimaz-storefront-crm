import type { SizeChart } from "../features/catalog/size-charts";

/** The shop's size chart for a department, highlighting the size the shopper picked (lab table .stbl). */
export function SizeChartTable({
	chart,
	selected,
}: {
	chart: SizeChart;
	selected?: string;
}) {
	const current = (size: string) => (selected === size ? "true" : undefined);
	const heights = [...new Set(chart.byHeight?.map((r) => r.height) ?? [])];
	const sizes = [...new Set(chart.byHeight?.map((r) => r.size) ?? [])];
	if (chart.byHeight)
		return (
			<div className="tblx size-chart">
				{/* Owner 04/11 ("cồng kềnh, dài"): one row per size and one column per height range, the weight in the
				    cell — 5 rows instead of 15. */}
				<table className="stbl size-matrix">
					<caption>
						Bảng size {chart.title.toLowerCase()} · cân nặng (kg) theo chiều cao
					</caption>
					<thead>
						<tr>
							<th scope="col">Size</th>
							{heights.map((h) => (
								<th scope="col" key={h}>
									{h}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{sizes.map((size) => (
							<tr
								key={size}
								aria-current={current(size)}
								className={current(size) && "on"}
							>
								<th scope="row">{size}</th>
								{heights.map((h) => (
									<td key={h}>
										{chart.byHeight?.find(
											(r) => r.size === size && r.height === h,
										)?.weight ?? "—"}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
				{chart.body && (
					<table className="stbl size-matrix">
						<caption>Số đo cơ thể · đơn vị cm</caption>
						<thead>
							<tr>
								<th scope="col">Size</th>
								{chart.body.columns.map((c) => (
									<th scope="col" key={c}>
										{c}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{Object.entries(chart.body.rows).map(([size, values]) => (
								<tr
									key={size}
									aria-current={current(size)}
									className={current(size) && "on"}
								>
									<th scope="row">{size}</th>
									{values.map((v, i) => (
										<td key={chart.body?.columns[i]}>{v}</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>
		);
	return (
		<div className="tblx size-chart">
			<table className="stbl">
				<caption>
					Bảng size {chart.title.toLowerCase()} · đơn vị {chart.unit}
				</caption>
				<thead>
					<tr>
						<th scope="col">Size</th>
						<th scope="col">
							{chart.measure}
							{chart.hint && <small>{chart.hint}</small>}
						</th>
					</tr>
				</thead>
				<tbody>
					{Object.entries(chart.rows).map(([size, value]) => (
						<tr
							key={size}
							aria-current={current(size)}
							className={current(size) && "on"}
						>
							<th scope="row">{size}</th>
							<td>
								{value} {chart.unit}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
