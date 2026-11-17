/**
 * "Dài 88 cm · Rộng 20 cm" from Nhanh "Kích thước": only the figures staff entered (owner 17/11). Each figure keeps
 * its label and unit on one line (no-break spaces), so a narrow phone wraps only between figures.
 */
export function measureText(
	m: { length?: number; width?: number; height?: number } | undefined,
) {
	if (!m) return undefined;
	const parts = (
		[
			["Dài", m.length],
			["Rộng", m.width],
			["Cao", m.height],
		] as const
	).flatMap(([label, cm]) =>
		cm ? [`${label} ${cm.toLocaleString("vi-VN")} cm`] : [],
	);
	return parts.length ? parts.join(" · ") : undefined;
}
