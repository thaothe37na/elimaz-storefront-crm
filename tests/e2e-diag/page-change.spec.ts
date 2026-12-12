import { expect, type Page, test } from "@playwright/test";

// Diagnostic, not part of any suite (Task 218): on GitHub's Linux WebKit a client page change sometimes fetches the next
// page (200) but never shows it. Same steps many times with the View Transitions API on (as shipped) and removed
// (React then swaps without a transition), counting page changes that do not arrive within 5 s. Each stuck case also
// records whether startViewTransition was called and whether its update callback finished.
const ROUNDS = 25;
async function watchTransitions(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as Record<string, number>;
		w.__vtCalls = 0;
		w.__vtUpdated = 0;
		const d = document as Document & {
			startViewTransition?: (cb: () => unknown) => {
				updateCallbackDone: Promise<unknown>;
			};
		};
		const original = d.startViewTransition?.bind(document);
		if (!original) return;
		d.startViewTransition = (cb) => {
			w.__vtCalls++;
			const t = original(cb);
			t.updateCallbackDone.then(() => w.__vtUpdated++).catch(() => undefined);
			return t;
		};
	});
}
const flows: [string, (page: Page) => Promise<RegExp>][] = [
	[
		"search",
		async (page) => {
			await page
				.locator(".header-search-open:visible, .header-search-icon:visible")
				.first()
				.click();
			const field = page
				.getByRole("search", { name: "Tìm sản phẩm" })
				.getByRole("searchbox", { name: "Tìm sản phẩm" });
			await field.fill("chan vay");
			await field.press("Enter");
			return /tim-kiem\?q=chan/;
		},
	],
	[
		"product card",
		async (page) => {
			await page
				.getByRole("link", { name: /Chân váy chữ A xòe/ })
				.first()
				.click();
			return /\/san-pham\/chan-vay-chu-a-xoe/;
		},
	],
];
for (const vt of [true, false])
	for (const [name, go] of flows)
		test(`${name}: page change arrives (view transitions ${vt ? "on" : "off"})`, async ({
			page,
		}) => {
			test.setTimeout(900_000);
			if (!vt)
				await page.addInitScript(() => {
					delete (Document.prototype as unknown as Record<string, unknown>)
						.startViewTransition;
				});
			let ok = 0;
			const stuck: string[] = [];
			for (let i = 0; i < ROUNDS; i++) {
				await page.goto("/");
				await page.waitForLoadState("networkidle");
				await watchTransitions(page);
				const target = await go(page);
				try {
					await expect(page).toHaveURL(target, { timeout: 5000 });
					await expect(page.locator("h1").first()).toBeVisible({
						timeout: 5000,
					});
					ok++;
				} catch {
					stuck.push(
						await page.evaluate(() => {
							const w = window as unknown as Record<string, number>;
							return `${location.pathname} calls=${w.__vtCalls} updated=${w.__vtUpdated}`;
						}),
					);
				}
			}
			console.log(
				`DIAG ${test.info().project.name} ${name} vt=${vt ? "on" : "off"} ok=${ok} stuck=${stuck.length} ${JSON.stringify(stuck)}`,
			);
		});
