// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seekAnimation } from "#lyric/dom/animation/seek.ts";

function fakeAnimation(delay: number, duration: number) {
	return {
		playbackRate: 2,
		currentTime: null as number | null,
		startTime: null as number | null,
		effect: { getComputedTiming: () => ({ delay, duration }) },
		play: vi.fn(),
		pause: vi.fn(),
	};
}

describe("seekAnimation", () => {
	beforeEach(() => {
		Object.defineProperty(document, "timeline", {
			configurable: true,
			value: { currentTime: 10000 },
		});
	});

	afterEach(() => {
		Reflect.deleteProperty(document, "timeline");
	});

	it("schedules the start of a playing animation seeked before its line", () => {
		const animation = fakeAnimation(0, 500);
		seekAnimation(animation as unknown as Animation, -2000, true);

		expect(animation.startTime).toBe(12000);
		expect(animation.playbackRate).toBe(1);
		expect(animation.play).not.toHaveBeenCalled();
	});

	it("holds a paused animation at a negative time", () => {
		const animation = fakeAnimation(0, 500);
		seekAnimation(animation as unknown as Animation, -2000, false);

		expect(animation.currentTime).toBe(-2000);
		expect(animation.pause).toHaveBeenCalled();
	});

	it("plays from a time inside the effect and pauses past its end", () => {
		const running = fakeAnimation(100, 500);
		seekAnimation(running as unknown as Animation, 300, true);
		expect(running.currentTime).toBe(300);
		expect(running.play).toHaveBeenCalled();

		const ended = fakeAnimation(100, 500);
		seekAnimation(ended as unknown as Animation, 600, true);
		expect(ended.currentTime).toBe(600);
		expect(ended.pause).toHaveBeenCalled();
	});
});
