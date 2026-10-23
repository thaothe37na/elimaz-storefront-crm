import type { SizeChart } from "../features/catalog/size-charts";

/** The shop's size chart for a department, highlighting the size the shopper picked. */
export function SizeChartTable({
	chart,
	selected,
}: {
	chart: SizeChart;
	selected?: string;
}) {
	return (
		<div className="size-chart">
			<table>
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
							aria-current={selected === size ? "true" : undefined}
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
