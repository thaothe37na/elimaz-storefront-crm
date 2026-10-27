import { photoWidths } from "./photo-sizes";

/**
 * Resizes catalog photos in the background, once per photo and width, so the first shopper to open a new product
 * does not wait ~1s per photo while the server shrinks Nhanh's PNG originals (up to 2.4 MB). Owner 28/10.
 * Resized photos stay on the data volume (.next/cache → /data/next-cache), so after a restart the pass mostly
 * finds cache hits. One request at a time keeps the shared VPS responsive. A failed photo is retried after the
 * next restart, not on every catalog rebuild.
 */
export function createPhotoWarmer({
	origin,
	fetch: fetchImpl = fetch,
	widths = photoWidths,
}: {
	origin: string;
	fetch?: typeof fetch;
	widths?: number[];
}) {
	const seen = new Set<string>();
	const queue: string[] = [];
	let running: Promise<void> | null = null;

	async function drain() {
		for (let url = queue.shift(); url; url = queue.shift())
			for (const w of widths) {
				const target = `${origin}/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=75`;
				try {
					// The same Accept as browsers get WebP for (next.config formats), so the cached entry is the one served.
					const res = await fetchImpl(target, {
						headers: { accept: "image/webp,image/*" },
					});
					await res.arrayBuffer();
				} catch {
					// Server busy or photo gone: shoppers still get it resized on demand.
				}
			}
	}

	return {
		warm(urls: Iterable<string>) {
			for (const url of urls)
				if (!seen.has(url)) {
					seen.add(url);
					queue.push(url);
				}
			if (!running && queue.length)
				running = drain().finally(() => {
					running = null;
				});
			return running ?? Promise.resolve();
		},
	};
}

// The production server warms its own cache (Docker: PORT=4175 on every interface); PHOTO_WARMUP=0 turns it off.
let shared: ReturnType<typeof createPhotoWarmer> | null = null;
export function warmCatalogPhotos(urls: Iterable<string>) {
	if (process.env.NODE_ENV !== "production" || process.env.PHOTO_WARMUP === "0")
		return;
	shared ??= createPhotoWarmer({
		origin: `http://127.0.0.1:${process.env.PORT ?? 3000}`,
	});
	void shared.warm(urls);
}
