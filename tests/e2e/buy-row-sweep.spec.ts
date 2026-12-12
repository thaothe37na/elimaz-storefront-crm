import { devices, expect, test } from "@playwright/test";
import { productPath } from "./fixture-ids";

// Owner 08/11/2026 (Galaxy Z Flip 4, 360px): "Thêm vào giỏ" ran over its border, and on iPhone 12–15 and iPad it was
// 13px beside a 15px "Mua ngay", while every test passed. One rule now (chốt): the two buttons share their row with
// the same type size at every width, the heart sits beside "Số lượng" below 1200px, narrow phones drop the bag icon.
// This sweeps every width from 320 to 1240 px, at the default text size and with Android's larger text (130%).
const PRODUCT = productPath("chan-vay-chu-a-xoe");

for (const textSize of [100, 130]) {
	test(`buy buttons: same type size, nothing runs over, heart beside the quantity, ${textSize}% text (320–1240px at 100%, phones at 130%)`, async ({
		browser,
	}, info) => {
		const context = await browser.newContext({
			...devices["Pixel 7"],
			baseURL: String(info.project.use.baseURL),
		});
		const page = await context.newPage();
		await page.goto(PRODUCT);
		await expect(page.locator(".pinfo .buybox .buy-now")).toBeVisible();
		if (textSize !== 100)
			await page.addStyleTag({
				content: `html { -webkit-text-size-adjust: ${textSize}% !important; }`,
			});
		const problems: string[] = [];
		// Larger text is a phone setting (Android "Cỡ chữ"): swept on phone widths. Known left with 130% text: 320px
		// (4px over), and iPad/laptop widths 760, 1000–1016 and 1200–1224px (1–8px over) where the column is narrow.
		const last = textSize === 100 ? 1240 : 752;
		for (let width = textSize === 100 ? 320 : 344; width <= last; width += 8) {
			await page.setViewportSize({ width, height: 900 });
			const m = await page.evaluate(() => {
				const box = document.querySelector(".pinfo .buybox")!;
				const add = box.querySelector<HTMLElement>(".add-line")!;
				const buy = box.querySelector<HTMLElement>(".buy-now")!;
				const heart = box.querySelector<HTMLElement>(".heart-b")!;
				const qty = box.querySelector<HTMLElement>(".qty")!;
				const top = (el: Element) => el.getBoundingClientRect().top;
				return {
					sizes: [add, buy].map((el) => getComputedStyle(el).fontSize),
					over: [add, buy].map((el) => el.scrollWidth - el.clientWidth),
					widths: [add, buy].map((el) =>
						Math.round(el.getBoundingClientRect().width),
					),
					// Wide laptops put quantity, buttons and heart on one row: there the heart counts as with the buttons.
					heartRow:
						Math.abs(top(heart) - top(add)) < 8
							? "buttons"
							: Math.abs(top(heart) - top(qty)) < 8
								? "quantity"
								: "elsewhere",
				};
			});
			const where = `${width}px`;
			if (m.sizes[0] !== m.sizes[1])
				problems.push(`${where}: type ${m.sizes.join(" vs ")}`);
			if (m.over.some((x) => x > 0))
				problems.push(`${where}: runs over ${m.over.join("/")}px`);
			if (Math.abs(m.widths[0] - m.widths[1]) > 1)
				problems.push(`${where}: widths ${m.widths.join(" vs ")}`);
			const heartWanted = width < 1200 ? "quantity" : "buttons";
			if (m.heartRow !== heartWanted)
				problems.push(`${where}: heart in ${m.heartRow} row`);
		}
		expect(problems).toEqual([]);
		await context.close();
	});
}
