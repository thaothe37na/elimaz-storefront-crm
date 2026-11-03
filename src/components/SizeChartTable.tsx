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
	if (chart.byHeight)
		return (
			<div className="tblx size-chart">
				<table className="stbl">
					<caption>
						Bảng size {chart.title.toLowerCase()} theo chiều cao – cân nặng
					</caption>
					<thead>
						<tr>
							<th scope="col">Size</th>
							<th scope="col">Chiều cao</th>
							<th scope="col">Cân nặng (kg)</th>
						</tr>
					</thead>
					<tbody>
						{chart.byHeight.map((row, i, all) => {
							const first = all[i - 1]?.size !== row.size;
							const span = all.filter((r) => r.size === row.size).length;
							return (
								<tr
									key={`${row.size}-${row.height}`}
									aria-current={current(row.size)}
									className={
										[first && "size-chart-group", current(row.size) && "on"]
											.filter(Boolean)
											.join(" ") || undefined
									}
								>
									{first && (
										<th scope="rowgroup" rowSpan={span}>
											{row.size}
										</th>
									)}
									<td>{row.height}</td>
									<td>{row.weight}</td>
								</tr>
							);
						})}
					</tbody>
				</table>
				{chart.body && (
					<table className="stbl">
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
