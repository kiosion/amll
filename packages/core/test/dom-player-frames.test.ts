// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LyricLine } from "#interfaces";
import { DomLyricPlayer } from "#lyric/dom/index.ts";

const lines: LyricLine[] = [0, 1, 2].map((i) => ({
	words: [{ word: `line ${i}`, startTime: i * 2000, endTime: i * 2000 + 1500 }],
	translatedLyric: "",
	romanLyric: "",
	startTime: i * 2000,
	endTime: i * 2000 + 1500,
	isBG: false,
	isDuet: false,
}));

function runUntilIdle(player: DomLyricPlayer, maxFrames = 2000): number {
	for (let frame = 0; frame < maxFrames; frame++) {
		player.update(16);
		if (!player._needsAnimationFrame()) return frame;
	}
	return maxFrames;
}

describe("DomLyricPlayer frame scheduling", () => {
	let player: DomLyricPlayer;

	beforeEach(() => {
		vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(
			() =>
				({
					pause: vi.fn(),
					play: vi.fn(),
					cancel: vi.fn(),
					effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
				}) as unknown as Animation,
		);
		player = new DomLyricPlayer();
		document.body.appendChild(player.getElement());
		player.setLyricLines(lines, 0);
	});

	afterEach(() => {
		player.dispose();
		vi.restoreAllMocks();
	});

	it("requests frames while playing", () => {
		player.resume();
		expect(runUntilIdle(player, 50)).toBe(50);
	});

	it("goes idle while paused until a seek", () => {
		player.pause();
		expect(runUntilIdle(player)).toBeLessThan(2000);

		const wake = vi.fn();
		player._onUpdateNeeded = wake;
		player.update(16);
		expect(wake).not.toHaveBeenCalled();

		player.setCurrentTime(4100, true);
		expect(wake).toHaveBeenCalled();
		expect(player._needsAnimationFrame()).toBe(true);
		expect(runUntilIdle(player)).toBeLessThan(2000);
	});
});
