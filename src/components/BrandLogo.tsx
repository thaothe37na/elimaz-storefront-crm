/**
 * Brand identity (owner 2026-10-27): the wide-set ELIMAZ wordmark, black on white, text only (owner 28/10: "bỏ cái
 * logo đi, giữ lại chữ thôi" — the M monogram stays only as the browser/app icon). "FEEL FREE TO BUY" sits under
 * the wordmark only where there is room (the desktop header); the link around it carries the accessible name.
 */
export function BrandLogo({ tagline = false }: { tagline?: boolean }) {
	return (
		<>
			<span className="brand-name">
				<span className="brand-word">ELIMAZ</span>
				{/* A real space, so the text reads "ELIMAZ Feel free to buy" (the flex column ignores it visually). */}
				{tagline && " "}
				{tagline && <span className="brand-tagline">Feel free to buy</span>}
			</span>
		</>
	);
}
