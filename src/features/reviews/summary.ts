"use client";
import { useEffect, useState } from "react";

export type Review = {
	id: string;
	rating: number;
	fit: "SMALL" | "TRUE" | "LARGE";
	size: string;
	color: string;
	heightCm?: number;
	weightKg?: number;
	body: string;
	authorName: string;
	createdAt: string;
};
export type ReviewSummary = {
	/** Sample reviews for a demo: shown as "Đánh giá minh hoạ", never as buyers' reviews. */
	demo?: boolean;
	count: number;
	average: number | null;
	fit: Record<Review["fit"], number>;
	reviews: Review[];
};

// One request per product page: the stars under the title, the fit line by the sizes and the reviews section share it.
const requests = new Map<string, Promise<ReviewSummary>>();
function load(slug: string) {
	let request = requests.get(slug);
	if (!request) {
		request = fetch("/api/engagement/reviews/" + encodeURIComponent(slug), {
			cache: "no-store",
		})
			.then((r) => (r.ok ? r.json() : Promise.reject(r)))
			.then((b: { data: ReviewSummary }) => b.data);
		request.catch(() => requests.delete(slug));
		requests.set(slug, request);
	}
	return request;
}

/**
 * Client demo view (owner 07/11): opening any page with ?demo=1 hides the "sample" labels on this browser only, so the
 * person showing the site to a client sees the reviews block as it will look; ?demo=0 brings the labels back. Every
 * other visitor keeps the labels.
 */
function demoView() {
	try {
		const flag = new URLSearchParams(window.location.search).get("demo");
		if (flag === "1") localStorage.setItem("elimaz-demo-view", "1");
		if (flag === "0") localStorage.removeItem("elimaz-demo-view");
		return localStorage.getItem("elimaz-demo-view") === "1";
	} catch {
		return false;
	}
}

export function useReviewSummary(slug: string) {
	const [state, setState] = useState<{
		summary: ReviewSummary | null;
		failed: boolean;
	}>({ summary: null, failed: false });
	useEffect(() => {
		let live = true;
		load(slug)
			.then(
				(summary) =>
					live &&
					setState({
						summary:
							summary.demo && demoView()
								? { ...summary, demo: false }
								: summary,
						failed: false,
					}),
			)
			.catch(() => live && setState({ summary: null, failed: true }));
		return () => {
			live = false;
		};
	}, [slug]);
	return state;
}

/** Share of fit votes saying "Vừa", or undefined when nobody has rated the fit yet. */
export function trueFitShare(summary: ReviewSummary | null) {
	if (!summary) return undefined;
	const total = summary.fit.SMALL + summary.fit.TRUE + summary.fit.LARGE;
	return total
		? { percent: Math.round((summary.fit.TRUE / total) * 100), total }
		: undefined;
}
