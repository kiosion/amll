// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LyricWord } from "#interfaces";
import type { DomLyricPlayer } from "#lyric/dom/index.ts";
import { LyricLineEl } from "#lyric/dom/lyric-line.ts";
import styles from "#styles/lyric-player.module.css";

const lines: LyricLineEl[] = [];

function renderWords(words: LyricWord[]): HTMLElement {
	const player = {
		_getIsNonDynamic: () => false,
	} as unknown as DomLyricPlayer;
	const line = new LyricLineEl(player, {
		words,
		startTime: Math.min(...words.map((word) => word.startTime)),
		endTime: Math.max(...words.map((word) => word.endTime)),
		translatedLyric: "",
		romanLyric: "",
		isBG: false,
		isDuet: false,
	});
	lines.push(line);
	line.rebuildElement();
	return line.getElement().children[0] as HTMLElement;
}

describe("LyricLineEl word emphasis", () => {
	beforeEach(() => {
		vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(
			() =>
				({
					pause: vi.fn(),
					cancel: vi.fn(),
				}) as unknown as Animation,
		);
	});

	afterEach(() => {
		for (const line of lines) line.dispose();
		lines.length = 0;
		vi.restoreAllMocks();
	});

	it("does not emphasize a long word with a sustained final syllable", () => {
		const words: LyricWord[] = [
			{ word: "It's ", startTime: 200961, endTime: 201112 },
			{ word: "a ", startTime: 201112, endTime: 201279 },
			{ word: "fe", startTime: 201279, endTime: 201402 },
			{ word: "mi", startTime: 201402, endTime: 201523 },
			{ word: "ni", startTime: 201523, endTime: 201715 },
			{ word: "no", startTime: 201715, endTime: 201927 },
			{ word: "me", startTime: 201927, endTime: 202090 },
			{ word: "non", startTime: 202090, endTime: 204600 },
		];
		const animate = vi.spyOn(HTMLElement.prototype, "animate");
		const main = renderWords(words);

		expect(main.textContent).toBe("It's a femininomenon");
		expect(main.querySelector(`.${styles.emphasize}`)).toBeNull();
		expect(animate).toHaveBeenCalledTimes(words.length);
		const lineStart = words[0].startTime;
		const chunk = words.slice(2);
		const chunkStart = chunk[0].startTime;
		const chunkEnd = chunk[chunk.length - 1].endTime;
		for (const [index, word] of words.entries()) {
			const float =
				index < 2
					? { delay: word.startTime - lineStart, duration: 1000 }
					: { delay: chunkStart - lineStart, duration: chunkEnd - chunkStart };
			expect(animate).toHaveBeenNthCalledWith(index + 1, expect.any(Array), {
				id: "float-word",
				...float,
				composite: "add",
				fill: "both",
				easing: "ease-out",
			});
		}
	});

	it("shortens the minimum float duration to three word periods on a fast line", () => {
		const words: LyricWord[] = [
			{ word: "go ", startTime: 0, endTime: 100 },
			{ word: "go ", startTime: 100, endTime: 200 },
			{ word: "go", startTime: 200, endTime: 300 },
		];
		const animate = vi.spyOn(HTMLElement.prototype, "animate");
		renderWords(words);

		for (const call of animate.mock.calls) {
			expect(call[1]).toMatchObject({ id: "float-word", duration: 300 });
		}
	});

	it.each([
		{ syllables: ["fore", "ver"], emphasized: true },
		{ syllables: ["some", "body"], emphasized: false },
		{ syllables: ["abcdefg", "h"], emphasized: false },
	])(
		"checks the combined length of $syllables",
		({ syllables, emphasized }) => {
			const main = renderWords(
				syllables.map((word, index) => ({
					word,
					startTime: index * 1200,
					endTime: (index + 1) * 1200,
				})),
			);

			expect(main.textContent).toBe(syllables.join(""));
			expect(main.querySelectorAll(`.${styles.emphasize}`)).toHaveLength(
				emphasized ? syllables.length : 0,
			);
		},
	);

	it.each([
		{ duration: 999, emphasized: false },
		{ duration: 1000, emphasized: true },
	])(
		"checks the combined duration of short syllables at $duration ms",
		({ duration, emphasized }) => {
			const main = renderWords([
				{ word: "su", startTime: 0, endTime: duration / 2 },
				{ word: "gar", startTime: duration / 2, endTime: duration },
			]);

			expect(main.textContent).toBe("sugar");
			expect(main.querySelectorAll(`.${styles.emphasize}`)).toHaveLength(
				emphasized ? 2 : 0,
			);
		},
	);

	it.each([
		{ word: "a", emphasized: false },
		{ word: "forever", emphasized: true },
		{ word: "somebody", emphasized: false },
	])("preserves emphasis for an unsplit $word", ({ word, emphasized }) => {
		const main = renderWords([{ word, startTime: 0, endTime: 1200 }]);

		expect(main.textContent).toBe(word);
		expect(main.querySelectorAll(`.${styles.emphasize}`)).toHaveLength(
			emphasized ? 1 : 0,
		);
	});

	it("strengthens only the last sung word of the line", () => {
		const animate = vi.spyOn(HTMLElement.prototype, "animate");
		renderWords([
			{ word: "baaaby ", startTime: 0, endTime: 2000 },
			{ word: "my ", startTime: 2000, endTime: 2100 },
			{ word: "by", startTime: 2100, endTime: 4100 },
		]);
		const glowDurations = animate.mock.calls
			.map((call) => call[1] as KeyframeAnimationOptions)
			.filter(
				({ id }) =>
					id?.startsWith("emphasize-word-") && id !== "emphasize-word-float",
			)
			.map((options) => options.duration);

		expect(glowDurations).toEqual([
			...new Array(6).fill(2000),
			...new Array(2).fill(2400),
		]);
	});

	it("preserves the duration threshold for individual CJK characters", () => {
		const main = renderWords([
			{ word: "\u4f60", startTime: 0, endTime: 999 },
			{ word: "\u597d", startTime: 999, endTime: 1999 },
		]);
		const emphasized = main.querySelectorAll(`.${styles.emphasize}`);

		expect(main.textContent).toBe("\u4f60\u597d");
		expect(emphasized).toHaveLength(1);
		expect(emphasized[0].textContent).toBe("\u597d");
	});
});
describe("LyricLineEl disable", () => {
	type FakeAnimation = {
		id: string;
		playbackRate: number;
		currentTime: number | null;
		delay: number;
		duration: number;
		effect: { getComputedTiming: () => ComputedEffectTiming };
		play: ReturnType<typeof vi.fn>;
		pause: ReturnType<typeof vi.fn>;
		cancel: ReturnType<typeof vi.fn>;
	};
	let animations: FakeAnimation[] = [];

	beforeEach(() => {
		animations = [];
		vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(
			(_frames, options) => {
				const timing = typeof options === "object" ? options : {};
				const animation: FakeAnimation = {
					id: timing.id ?? "",
					playbackRate: 1,
					currentTime: 0,
					delay: Number(timing.delay ?? 0),
					duration: Number(timing.duration ?? 0),
					effect: {
						getComputedTiming: () => ({
							delay: animation.delay,
							duration: animation.duration,
						}),
					},
					play: vi.fn(),
					pause: vi.fn(),
					cancel: vi.fn(),
				};
				animations.push(animation);
				return animation as unknown as Animation;
			},
		);
	});

	afterEach(() => {
		for (const line of lines) line.dispose();
		lines.length = 0;
		vi.restoreAllMocks();
	});

	const isFloat = (a: FakeAnimation) =>
		a.id === "float-word" || a.id === "emphasize-word-float";

	/** 按语义分组：上浮与辉光的回落方式不同，不能共用一套断言 */
	function disableAt(progress: (animation: FakeAnimation) => number) {
		renderWords([
			{ word: "Hi ", startTime: 0, endTime: 300 },
			{ word: "forever", startTime: 300, endTime: 1500 },
		]);
		for (const a of animations) {
			a.currentTime = progress(a);
			a.play.mockClear();
			a.pause.mockClear();
		}
		lines[lines.length - 1].disable();
		return {
			wordFloats: animations.filter((a) => a.id === "float-word"),
			emphasisFloats: animations.filter((a) => a.id === "emphasize-word-float"),
			glows: animations.filter(
				(a) => a.id.startsWith("emphasize-word") && !isFloat(a),
			),
		};
	}

	it("stops animations that have not started so they cannot fire later", () => {
		disableAt(() => 0);
		for (const a of animations) {
			expect(a.play).not.toHaveBeenCalled();
			expect(a.pause).toHaveBeenCalledOnce();
		}
	});

	it("sinks every float animation at its original speed", () => {
		const { wordFloats, emphasisFloats } = disableAt(
			(a) => a.delay + a.duration / 2,
		);
		expect(wordFloats.length).toBeGreaterThan(0);
		expect(emphasisFloats.length).toBeGreaterThan(0);
		for (const a of [...wordFloats, ...emphasisFloats]) {
			expect(a.playbackRate).toBe(-1);
			expect(a.play).toHaveBeenCalledOnce();
		}
	});

	it("eases emphasis before its peak back to rest within 250 ms", () => {
		const { glows } = disableAt((a) => a.delay + a.duration / 4);
		expect(glows.length).toBeGreaterThan(0);
		for (const a of glows) {
			expect(a.playbackRate).toBeLessThan(0);
			// 剩余的四分之一进度被压进 250ms，允许浮点误差
			expect(a.duration / 4 / -a.playbackRate).toBeLessThanOrEqual(250 + 1e-9);
		}
	});

	it("lets emphasis past its peak finish forward within 250 ms", () => {
		const { glows } = disableAt((a) => a.delay + a.duration * 0.75);
		expect(glows.length).toBeGreaterThan(0);
		for (const a of glows) {
			expect(a.playbackRate).toBeGreaterThan(0);
			// 剩余的四分之一进度被压进 250ms，允许浮点误差
			expect(a.duration / 4 / a.playbackRate).toBeLessThanOrEqual(250 + 1e-9);
		}
	});

	it("leaves emphasis that already finished at rest", () => {
		const { glows } = disableAt((a) => a.delay + a.duration);
		expect(glows.length).toBeGreaterThan(0);
		for (const a of glows) {
			expect(a.play).not.toHaveBeenCalled();
			expect(a.pause).not.toHaveBeenCalled();
		}
	});
});
