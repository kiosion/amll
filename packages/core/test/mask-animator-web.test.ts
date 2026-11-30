// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebMaskAnimator } from "#lyric/dom/animation/mask/animator-web.ts";
import type { MaskTargetWord } from "#lyric/dom/animation/mask/types.ts";

interface Call {
	element: HTMLElement;
	frames: Keyframe[];
	options: KeyframeAnimationOptions;
}

let calls: Call[] = [];

function word(
	text: string,
	startTime: number,
	endTime: number,
	width = 100,
): MaskTargetWord {
	return {
		word: text,
		startTime,
		endTime,
		mainElement: document.createElement("span"),
		width,
		height: 40,
		padding: 0,
	};
}

function apply(words: MaskTargetWord[]) {
	new WebMaskAnimator(words, {
		lineStartTime: words[0].startTime,
		lineEndTime: Math.max(...words.map((w) => w.endTime)),
		wordFadeWidth: 0.5,
		supportMaskImage: true,
	}).apply();
	return calls;
}

const px = (frame: Keyframe) => Number.parseFloat(String(frame.maskPosition));

describe("WebMaskAnimator", () => {
	beforeEach(() => {
		calls = [];
		vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (
			this: HTMLElement,
			frames,
			options,
		) {
			calls.push({
				element: this,
				frames: frames as Keyframe[],
				options: options as KeyframeAnimationOptions,
			});
			return { pause: vi.fn(), cancel: vi.fn() } as unknown as Animation;
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("limits each word's animation to the span in which its mask moves", () => {
		const [first, second] = apply([
			word("one ", 1000, 2000),
			word("two", 3000, 4000),
		]);

		expect(Number(first.options.delay)).toBeLessThan(250);
		expect(Number(second.options.delay)).toBeGreaterThan(800);
		expect(
			Number(second.options.delay) + Number(second.options.duration),
		).toBeCloseTo(3000, -2);
		for (const { frames } of [first, second]) {
			expect(frames[0].offset).toBe(0);
			expect(frames[frames.length - 1].offset).toBe(1);
		}
	});

	it("eases the sweep across the pause between words", () => {
		const [first] = apply([word("one ", 1000, 2000), word("two", 3000, 4000)]);
		const positions = first.frames.map(px);

		for (let i = 1; i < positions.length; i++) {
			expect(positions[i]).toBeGreaterThanOrEqual(positions[i - 1]);
		}
		expect(positions.length).toBeGreaterThan(10);
	});

	it("reverses the gradient and the sweep of a right-to-left word", () => {
		const [ltr] = apply([word("hello", 0, 1000)]);
		calls = [];
		const [rtl] = apply([word("مرحبا", 0, 1000)]);

		expect(ltr.element.style.maskImage).toContain("to right");
		expect(rtl.element.style.maskImage).toContain("to left");
		expect(px(ltr.frames[0])).toBeLessThan(px(ltr.frames.at(-1) as Keyframe));
		expect(px(rtl.frames[0])).toBeGreaterThan(
			px(rtl.frames.at(-1) as Keyframe),
		);
	});

	it("narrows the fade band of a word narrower than the band", () => {
		const [narrow] = apply([word("a", 0, 1000, 10)]);

		expect(narrow.element.style.maskSize).toBe("340% 100%");
	});
});
