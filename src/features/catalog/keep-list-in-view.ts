/**
 * After a filter or sort change (owner 05/11: "search cái là nó quay lên đầu trang, giật giật"), the page stays where
 * the shopper is; only when they have scrolled past the top of the product list does it glide back to that top, under
 * the sticky header. Used with router.push(url, { scroll: false }).
 */
export function keepListInView() {
	const list = document.querySelector(".list-body");
	if (!list) return;
	const header = document.querySelector("header");
	const offset = (header?.getBoundingClientRect().bottom ?? 0) + 12;
	const top = list.getBoundingClientRect().top;
	if (top < offset) {
		const reduce = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		window.scrollTo({
			top: window.scrollY + top - offset,
			behavior: reduce ? "auto" : "smooth",
		});
	}
}
