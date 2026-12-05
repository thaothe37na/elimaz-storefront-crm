import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	guardViewTransitions,
	TRANSITION_LIMIT_MS,
} from "../src/components/PageTransition";

// Safety cut of page transitions (owner 05/12): after 1 s a transition still running is skipped, and an update the
// browser never ran is run (once), so a page change stuck in the View Transitions API still shows the new page; a
// normal one is left alone.
type Started = {
	arg: unknown;
	finish: () => void;
	skipTransition: ReturnType<typeof vi.fn>;
};
/** A fake document; `runsUpdate`: the browser calls the update itself (a normal transition) or never (stuck). */
function fakeDocument(runsUpdate: boolean) {
	const started: Started[] = [];
	const doc = {
		startViewTransition: vi.fn((arg?: unknown) => {
			let finish = () => undefined as void;
			const finished = new Promise<void>((resolve) => {
				finish = resolve;
			});
			const t = { arg, finished, skipTransition: vi.fn(), finish };
			started.push(t);
			if (runsUpdate) {
				const update =
					typeof arg === "function"
						? arg
						: (arg as { update?: () => unknown })?.update;
				void Promise.resolve().then(() => update?.());
			}
			return t;
		}),
	};
	return { doc, started };
}

describe("page transition safety cut", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("stuck with the update never run by the browser: at 1 s the update runs once and the transition is skipped", async () => {
		const { doc, started } = fakeDocument(false);
		guardViewTransitions(doc);
		const update = vi.fn();
		doc.startViewTransition(update as never);
		await vi.advanceTimersByTimeAsync(TRANSITION_LIMIT_MS - 1);
		expect(update).not.toHaveBeenCalled();
		expect(started[0].skipTransition).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(update).toHaveBeenCalledTimes(1);
		expect(started[0].skipTransition).toHaveBeenCalledTimes(1);
		// The browser calling the update late does not run it a second time.
		(started[0].arg as () => void)();
		expect(update).toHaveBeenCalledTimes(1);
	});

	it("stuck after the update ran (animation never ends): skipped at 1 s, the update not run again", async () => {
		const { doc, started } = fakeDocument(true);
		guardViewTransitions(doc);
		const update = vi.fn();
		doc.startViewTransition({ update } as never);
		await vi.advanceTimersByTimeAsync(TRANSITION_LIMIT_MS);
		expect(update).toHaveBeenCalledTimes(1);
		expect(started[0].skipTransition).toHaveBeenCalledTimes(1);
	});

	it("a normal transition (finished in time) is never touched", async () => {
		const { doc, started } = fakeDocument(true);
		guardViewTransitions(doc);
		const update = vi.fn();
		doc.startViewTransition(update as never);
		await vi.advanceTimersByTimeAsync(300);
		started[0].finish();
		await vi.advanceTimersByTimeAsync(TRANSITION_LIMIT_MS * 2);
		expect(update).toHaveBeenCalledTimes(1);
		expect(started[0].skipTransition).not.toHaveBeenCalled();
	});

	it("the browser gets the same kind of argument; removing the guard restores the API", async () => {
		const { doc, started } = fakeDocument(true);
		const original = doc.startViewTransition;
		const remove = guardViewTransitions(doc);
		const update = vi.fn();
		doc.startViewTransition({ update, types: ["page"] } as never);
		expect(started[0].arg).toMatchObject({ types: ["page"] });
		await vi.advanceTimersByTimeAsync(0);
		expect(update).toHaveBeenCalledTimes(1);
		remove();
		expect(doc.startViewTransition).toBe(original);
	});

	it("a browser without the View Transitions API: nothing to guard", () => {
		const doc = {};
		const remove = guardViewTransitions(doc);
		remove();
		expect(doc).toEqual({});
	});
});
