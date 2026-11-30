import { describe, expect, it, vi } from "vitest";
import type { LyricLine } from "#interfaces";
import { LyricLineRenderMode } from "#lyric/base/consts.ts";
import {
	LyricLineGroupBase,
	type LyricPlayerFlags,
} from "#lyric/base/group.ts";
import type { LyricLineBase } from "#lyric/base/line.ts";
import { Duration } from "#utils/time.ts";

function fakeLine(words: [number, number][], endTime: number) {
	const line: LyricLine = {
		words: words.map(([startTime, end]) => ({
			word: "word ",
			startTime,
			endTime: end,
		})),
		translatedLyric: "",
		romanLyric: "",
		startTime: words[0][0],
		endTime,
		isBG: false,
		isDuet: false,
	};
	return {
		getLine: () => line,
		enable: vi.fn(),
		disable: vi.fn(),
		setTransform: vi.fn(),
		update: vi.fn(),
		commitChanges: vi.fn(),
	};
}

class TestGroup extends LyricLineGroupBase {
	constructor(
		protected readonly lyricPlayer: LyricPlayerFlags,
		mainLine: LyricLineBase,
		bgLine?: LyricLineBase,
	) {
		super(mainLine, bgLine);
	}
	getElement(): Element {
		return {} as Element;
	}
	isInRenderRange(): boolean {
		return true;
	}
	protected renderStyles(): void {}
}

function setup(withBackground: boolean) {
	let now = 0;
	const player: LyricPlayerFlags = {
		getEnableSpring: () => true,
		getEnableScale: () => true,
		getIsPlaying: () => true,
		getAlwaysPostpositionBackground: () => false,
		getCurrentTime: () => now,
	};
	// The main line's bounds cover its background line, as parsed TTML gives them.
	const main = fakeLine(
		[
			[0, 500],
			[500, 1000],
		],
		5000,
	);
	const bg = fakeLine([[200, 5000]], 5000);
	const group = new TestGroup(
		player,
		main as unknown as LyricLineBase,
		withBackground ? (bg as unknown as LyricLineBase) : undefined,
	);
	return {
		group,
		main,
		bg,
		at: (ms: number) => {
			now = ms;
		},
	};
}

const lastRenderMode = (line: ReturnType<typeof fakeLine>) =>
	line.setTransform.mock.lastCall?.[4];

describe("LyricLineGroupBase main line activity", () => {
	it("deactivates the main line after the hold past its last word while the background line sings", () => {
		const { group, main, bg, at } = setup(true);
		at(100);
		group.enable();
		group.setTransform(0, true, Duration.ZERO, true, 1, 0, true);
		expect(main.enable).toHaveBeenCalledOnce();
		expect(lastRenderMode(main)).toBe(LyricLineRenderMode.GRADIENT);

		at(1500);
		group.update(Duration.fromMillis(16));
		expect(main.disable).not.toHaveBeenCalled();

		at(1600);
		group.update(Duration.fromMillis(16));
		expect(main.disable).toHaveBeenCalledOnce();
		expect(lastRenderMode(main)).toBe(LyricLineRenderMode.SOLID);
		expect(lastRenderMode(bg)).toBe(LyricLineRenderMode.GRADIENT);
		expect(bg.disable).not.toHaveBeenCalled();
	});

	it("leaves the main line inactive when enabled after its last word", () => {
		const { group, main, bg, at } = setup(true);
		at(3000);
		group.enable();
		group.setTransform(0, true, Duration.ZERO, true, 1, 0, true);

		expect(main.enable).not.toHaveBeenCalled();
		expect(bg.enable).toHaveBeenCalledOnce();
		expect(lastRenderMode(main)).toBe(LyricLineRenderMode.SOLID);
	});

	it("keeps a main line without a background line active for its whole bounds", () => {
		const { group, main, at } = setup(false);
		at(100);
		group.enable();
		at(3000);
		group.update(Duration.fromMillis(16));
		group.setTransform(0, true, Duration.ZERO, true, 1, 0, true);

		expect(main.disable).not.toHaveBeenCalled();
		expect(lastRenderMode(main)).toBe(LyricLineRenderMode.GRADIENT);
	});
});
