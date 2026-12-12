import { jsonLdText } from "../features/seo/seo";

/**
 * schema.org data for Google (not shown). A JSON-LD block is data, not a script the browser runs, so the CSP nonce is
 * not needed; it is passed anyway when the layout has one, so a stricter future CSP keeps it.
 */
export function JsonLd({ data, nonce }: { data: unknown; nonce?: string }) {
	return (
		<script
			type="application/ld+json"
			nonce={nonce}
			// Escaped JSON (see jsonLdText), never markup.
			dangerouslySetInnerHTML={{ __html: jsonLdText(data) }}
		/>
	);
}
