import { describe, expect, it } from "vitest";
import { modelNote } from "../src/features/content/products";
import { siteConfig, siteFromCrm } from "../src/server/site/config";
import { LEGACY_SOURCE } from "../src/features/checkout/legacy-source";

describe("site config (footer, legal, freeship)", () => {
	it("shows nothing invented when the company has not provided values", () => {
		const site = siteConfig({});
		expect(site.business).toEqual({
			name: undefined,
			taxCode: undefined,
			registrationDate: undefined,
			registrationPlace: undefined,
			address: undefined,
			email: undefined,
			legalRepresentative: undefined,
			household: false,
			hotline: undefined,
		});
		// Approved 19/11/2026: the Bộ Công Thương record is built in.
		expect(site.moitUrl).toBe(
			"https://online.gov.vn/nen-tang/8658aa0e-f062-4e26-872b-167e1a07e388",
		);
		// The only built-in values: the social pages the owner gave (2026-10-23).
		expect(site.social).toEqual([
			{ label: "Facebook", href: "https://www.facebook.com/ElimazFashion/" },
			{ label: "TikTok", href: "https://www.tiktok.com/@elimaz.vn" },
		]);
		expect(site.freeShipThreshold).toBeUndefined();
	});
	it("keeps valid values and drops only the malformed one", () => {
		const site = siteConfig({
			SITE_COMPANY_NAME: "Công ty thử",
			SITE_EMAIL: "not-an-email",
			SITE_FACEBOOK_URL: "https://facebook.com/elimaz.test",
			SITE_INSTAGRAM_URL: "http://insecure.example",
			SITE_FREE_SHIP_THRESHOLD: "500000",
		});
		expect(site.business.name).toBe("Công ty thử");
		expect(site.business.email).toBeUndefined();
		expect(site.social).toEqual([
			{ label: "Facebook", href: "https://facebook.com/elimaz.test" },
			{ label: "TikTok", href: "https://www.tiktok.com/@elimaz.vn" },
		]);
		expect(site.freeShipThreshold).toBe(500000);
	});
	it("reads the threshold from SITE_FREE_SHIP_THRESHOLD only (Task 222: the old POS variable is gone) and the live stage", () => {
		const site = siteConfig({
			SITE_FREE_SHIP_THRESHOLD: "600000",
			[`${LEGACY_SOURCE.toUpperCase()}_FREE_SHIP_THRESHOLD`]: "500000",
			DEPLOYMENT_STAGE: "live",
		});
		expect(site.freeShipThreshold).toBe(600000);
		expect(
			siteConfig({
				[`${LEGACY_SOURCE.toUpperCase()}_FREE_SHIP_THRESHOLD`]: "500000",
			}).freeShipThreshold,
		).toBeUndefined();
		expect(site.staging).toBe(false);
	});
	it("formats the model note only from given measurements", () => {
		expect(modelNote({ heightCm: 165, weightKg: 49, size: "S" })).toBe(
			"Người mẫu cao 165 cm, nặng 49 kg, mặc size S.",
		);
		expect(modelNote({ heightCm: 170, size: "M", color: "Be" })).toBe(
			"Người mẫu cao 170 cm, mặc size M màu Be.",
		);
	});
});
it("links the BCT badge only to an online.gov.vn record", () => {
	expect(
		siteConfig({ SITE_MOIT_URL: "https://online.gov.vn/Home/WebDetails/12345" })
			.moitUrl,
	).toBe("https://online.gov.vn/Home/WebDetails/12345");
	// A link elsewhere is ignored; the badge keeps our approved record.
	expect(
		siteConfig({ SITE_MOIT_URL: "https://example.com/fake-badge" }).moitUrl,
	).toBe("https://online.gov.vn/nen-tang/8658aa0e-f062-4e26-872b-167e1a07e388");
});

// Owner 07/11/2026: the website is run by a household business; the footer reads like its licence.
it("marks a household business only for SITE_BUSINESS_TYPE=ho-kinh-doanh", () => {
	const site = siteConfig({
		SITE_BUSINESS_TYPE: "ho-kinh-doanh",
		SITE_TAX_CODE: "024192004430",
		SITE_HOTLINE: "0982 498 650",
	});
	expect(site.business.household).toBe(true);
	expect(site.business.hotline).toBe("0982 498 650");
	expect(siteConfig({ SITE_BUSINESS_TYPE: "cong-ty" }).business.household).toBe(
		false,
	);
});

describe("website settings from the CRM (plan WS-4)", () => {
	const env = {
		SITE_COMPANY_NAME: "Tên ở máy chủ",
		SITE_HOTLINE: "0900 000 001",
	};
	it("no answer yet, or nothing filled in: the env values stay", () => {
		const base = siteConfig(env);
		expect(siteFromCrm(base, null)).toBe(base);
		expect(siteFromCrm(base, { household: true, hotline: " " })).toBe(base);
	});
	it("once the shop fills a field, the CRM decides; an empty one is hidden, Zalo and hours keep the built-in value", () => {
		const base = siteConfig(env);
		const site = siteFromCrm(base, {
			household: true,
			businessName: "HKD Thử",
			registeredOn: "2017-04-19",
			facebookUrl: "https://facebook.com/thu",
		});
		expect(site.hideMissing).toBe(true);
		expect(site.business).toMatchObject({
			name: "HKD Thử",
			registrationDate: "19/04/2017",
			household: true,
		});
		expect(site.business.hotline).toBeUndefined();
		expect(site.moitUrl).toBeUndefined();
		expect(site.social).toEqual([
			{ label: "Facebook", href: "https://facebook.com/thu" },
		]);
		expect(site.support).toEqual(base.support);
	});
	it("Zalo and hours from the CRM; a link that is not https or not the ministry's is not used", () => {
		const base = siteConfig(env);
		const site = siteFromCrm(base, {
			household: false,
			supportHours: "8:00–21:00",
			zaloUrl: "https://zalo.me/123",
			tiktokUrl: "javascript:alert(1)",
			moitUrl: "https://example.com/x",
		});
		expect(site.support).toMatchObject({
			zalo: "https://zalo.me/123",
			hours: "8:00–21:00",
		});
		expect(site.social).toEqual([]);
		expect(site.moitUrl).toBeUndefined();
		expect(
			siteFromCrm(base, { household: false, zaloUrl: "http://zalo.me/1" })
				.support.zalo,
		).toBe(base.support.zalo);
	});
});
