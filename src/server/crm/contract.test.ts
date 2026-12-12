import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	checkContract,
	extractWebContract,
	paths,
	stamp,
} from "../../../scripts/crm-contract.mjs";
import { contractRoutes } from "../../../tests/support/fake-crm";

const root = join(__dirname, "../../..");
const contractText = readFileSync(paths.contract, "utf8");
const generatedText = readFileSync(paths.generated, "utf8");

describe("crm:contract", () => {
	it("--check passes on the committed files (and against ../crm when it is there)", () => {
		const run = spawnSync(
			process.execPath,
			["scripts/crm-contract.mjs", "--check"],
			{ cwd: root, encoding: "utf8" },
		);
		expect(run.stderr).toBe("");
		expect(run.status).toBe(0);
	});

	it("--check is red when contracts.gen.ts is edited by hand", () => {
		const edited = generatedText.replace(
			"grandTotal: number;",
			"grandTotal: string;",
		);
		expect(edited).not.toBe(generatedText);
		expect(checkContract({ contractText, generatedText: edited })).toEqual([
			"contracts.gen.ts was edited by hand: regenerate with npm run crm:contract",
		]);
		expect(
			checkContract({
				contractText,
				generatedText: `${generatedText}// extra\n`,
			}),
		).toHaveLength(1);
		expect(
			checkContract({
				contractText,
				generatedText: generatedText.split("\n").slice(3).join("\n"),
			})[0],
		).toMatch(/no crm-contract stamp/);
	});

	it("--check is red when the copy of the contract changed without regenerating", () => {
		expect(
			checkContract({ contractText: `${contractText}# x\n`, generatedText }),
		).toEqual([
			"contracts.gen.ts was not generated from contracts/crm-openapi.yaml: run npm run crm:contract",
		]);
	});

	it("--check is red when the CRM contract moved on", () => {
		const upstream = existsSync(paths.upstream)
			? readFileSync(paths.upstream, "utf8")
			: undefined;
		if (!upstream) return; // CI has no ../crm: the stamp checks above still run
		const moved = upstream.replace(
			"operationId: webCreateOrder",
			"operationId: webCreateOrder2",
		);
		expect(
			checkContract({ contractText, generatedText, upstreamText: moved })[0],
		).toMatch(/differs from the \/api\/v1\/web/);
	});

	it("the stamp covers exactly the body", () => {
		const body = "export type X = 1;\n";
		expect(
			checkContract({ contractText, generatedText: stamp(contractText, body) }),
		).toEqual([]);
	});

	it("keeps only /api/v1/web/* paths and the components they reach", () => {
		const paths = contractText.match(/^ {2}\/[^:]+:/gm) ?? [];
		expect(paths.length).toBeGreaterThan(10);
		for (const p of paths) expect(p).toMatch(/^ {2}\/api\/v1\/web\//);
		expect(contractText).toMatch(/^ {4}IdempotencyKey:/m);
		expect(contractText).toMatch(/^ {4}ServiceKey:/m);
		expect(contractText).toMatch(/^ {4}WebOrderRequest:/m);
		for (const ref of contractText.matchAll(/#\/components\/(\w+)\/([\w.-]+)/g))
			expect(contractText, `${ref[0]} is copied`).toMatch(
				new RegExp(`^ {4}${ref[2]}:`, "m"),
			);
		const ops = contractRoutes().map((r) => r.operation);
		expect(ops).toEqual(
			expect.arrayContaining([
				"webCreateOrder",
				"webCatalogProducts",
				"webAvailability",
				"webCatalogChanges",
			]),
		);
	});

	it("extraction is byte-for-byte and attaches leading comments to the next key", () => {
		const text = [
			"openapi: 3.0.3",
			"info:",
			"  title: T",
			"paths:",
			"  /api/v1/orders:",
			"    get:",
			"      operationId: staffOnly",
			'      responses: { default: { $ref: "#/components/responses/Staff" } }',
			"  # about the web path",
			"  /api/v1/web/a/{id}:",
			"    get:",
			"      operationId: webA",
			"      responses:",
			"        default:",
			'          $ref: "#/components/responses/Err"',
			"components:",
			"  responses:",
			"    Staff:",
			"      description: x",
			"    # error comment",
			"    Err:",
			"      description: e",
			"      content:",
			'        application/json: { schema: { $ref: "#/components/schemas/E" } }',
			"  schemas:",
			"    E:",
			"      type: object",
			"    Unused:",
			"      type: string",
			"",
		].join("\n");
		const out = extractWebContract(text);
		expect(out).toContain("  # about the web path\n  /api/v1/web/a/{id}:");
		expect(out).toContain("    # error comment\n    Err:");
		expect(out).not.toContain("staffOnly");
		expect(out).not.toContain("Staff:");
		expect(out).not.toContain("Unused");
		expect(out).toContain("    E:\n      type: object");
		expect(() =>
			extractWebContract(text.replace("    E:\n", "    F:\n")),
		).toThrow(/Missing component #\/components\/schemas\/E/);
	});
});
