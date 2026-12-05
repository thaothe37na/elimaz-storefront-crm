import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	guardViewTransitions,
	TRANSITION_LIMIT_MS,
} from "../src/components/PageTransition";

// Safety cut of page transitions (owner 05/12): a transition still running after 1 s is skipped, so a page change that
// got stuck in the View Transitions API still shows the new page; a normal one is left alone.
function fakeDocument() {
	const started: {
		finish: () => void;
		skipTransition: ReturnType<typeof vi.fn>;
	}[] = [];
	const doc = {
		startViewTransition: vi.fn((_update?: unknown) => {
			let finish = () => undefined as void;
			const finished = new Promise<void>((resolve) => {
				finish = resolve;
			});
			const t = { finished, skipTransition: vi.fn(), finish };
			started.push(t);
			return t;
		}),
	};
	return { doc, started };
}

describe("page transition safety cut", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("a transition stuck past 1 s is skipped, so the new page shows", async () => {
		const { doc, started } = fakeDocument();
		guardViewTransitions(doc);
		doc.startViewTransition(() => undefined);
		await vi.advanceTimersByTimeAsync(TRANSITION_LIMIT_MS - 1);
		expect(started[0].skipTransition).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(started[0].skipTransition).toHaveBeenCalledTimes(1);
	});

	it("a normal transition (finished in time) is never touched", async () => {
		const { doc, started } = fakeDocument();
		guardViewTransitions(doc);
		doc.startViewTransition(() => undefined);
		await vi.advanceTimersByTimeAsync(300);
		started[0].finish();
		await vi.advanceTimersByTimeAsync(TRANSITION_LIMIT_MS * 2);
		expect(started[0].skipTransition).not.toHaveBeenCalled();
	});

	it("the original API still starts the transition with the same arguments; removing the guard restores it", () => {
		const { doc } = fakeDocument();
		const original = doc.startViewTransition;
		const remove = guardViewTransitions(doc);
		const update = () => undefined;
		doc.startViewTransition(update as never);
		expect(original).toHaveBeenCalledWith(update);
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
