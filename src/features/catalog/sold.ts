/**
 * "Đã bán 250+ trong 30 ngày" (approved 2026-10-24): only from 100 units, rounded down to a step of 50 so the figure
 * never overstates; below that nothing is shown.
 */
export function soldLabel(units: number | undefined) {
	if (!units || units < 100) return undefined;
	return `Đã bán ${Math.floor(units / 50) * 50}+ trong 30 ngày`;
}
