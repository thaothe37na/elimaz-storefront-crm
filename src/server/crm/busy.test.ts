import { describe, expect, it, vi } from "vitest";
import { BUSY_MAX_RESENDS, resendWhileBusy } from "./busy";
import type { CrmResult } from "./errors";

const busy = (retryAfterMs: number): CrmResult<string> => ({
	ok: false,
	kind: "retry",
	retryAfterMs,
	error: "request_in_progress",
});
const done: CrmResult<string> = {
	ok: true,
	status: 200,
	data: "ok",
	replayed: false,
};

describe("resendWhileBusy (Task 534)", () => {
	it("waits Retry-After between sends and returns the first real answer", async () => {
		const answers = [busy(1000), busy(2500), done];
		const send = vi.fn(async () => answers.shift() as CrmResult<string>);
		const sleep = vi.fn(async () => {});
		expect(await resendWhileBusy(send, sleep)).toBe(done);
		expect(send).toHaveBeenCalledTimes(3);
		expect(sleep.mock.calls).toEqual([[1000], [2500]]);
	});
	it("gives up after the cap and returns the busy answer", async () => {
		const send = vi.fn(async () => busy(1000));
		const sleep = vi.fn(async () => {});
		const r = await resendWhileBusy(send, sleep);
		expect(send).toHaveBeenCalledTimes(1 + BUSY_MAX_RESENDS);
		expect(r).toMatchObject({ kind: "retry", error: "request_in_progress" });
	});
	it("does not wait for a Retry-After above the cap", async () => {
		const send = vi.fn(async () => busy(3001));
		const sleep = vi.fn(async () => {});
		await resendWhileBusy(send, sleep);
		expect(send).toHaveBeenCalledTimes(1);
		expect(sleep).not.toHaveBeenCalled();
	});
	it("does not touch other answers (503 retry_later, final, unreachable)", async () => {
		for (const r of [
			{ ok: false, kind: "retry", retryAfterMs: 1000, error: "retry_later" },
			{ ok: false, kind: "final", status: 409, error: "out_of_stock", body: {} },
			{ ok: false, kind: "unreachable", cause: "timeout" },
		] as CrmResult<string>[]) {
			const send = vi.fn(async () => r);
			const sleep = vi.fn(async () => {});
			expect(await resendWhileBusy(send, sleep)).toBe(r);
			expect(send).toHaveBeenCalledTimes(1);
		}
	});
});
