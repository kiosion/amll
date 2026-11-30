import { clamp, clamp01 } from "#utils/clamp.ts";
import { isRTL } from "#utils/is-rtl.ts";
import { seekAnimation } from "../seek.ts";
import type { LineMaskAnimator, MaskContext, MaskTargetWord } from "./types.ts";
import { generateFadeGradient } from "./utils.ts";

interface KeyframeTimelineCursor {
	curPos: number;
	lastPos: number;
	timeOffset: number;
	lastTime: number;
	lastTimeStamp: number;
	frames: Keyframe[];
	/** The unclamped mask position of each frame, which the sweep is averaged over. */
	positions: number[];
}

interface KeyframeConfig {
	readonly minOffset: number;
	readonly fadeWidth: number;
	readonly maskAt: (position: number) => string;
}

interface Sweep {
	readonly frames: Keyframe[];
	readonly delay: number;
	readonly duration: number;
}

// A band wider than its word fades the whole glyph at once, and is narrowed to
// the word's width. The floor keeps it near the line's own softness.
const MIN_FADE_RATIO = 0.7;

const SWEEP_WINDOW_MS = 100;
const SWEEP_TAPS = 8;
const SWEEP_STEP_MS = 1000 / 60;

function narrowedFadeWidth(fadeWidth: number, wordWidth: number): number {
	if (!(wordWidth > 0)) return fadeWidth;
	return clamp(wordWidth, fadeWidth * MIN_FADE_RATIO, fadeWidth);
}

function trackAt(times: number[], positions: number[], ms: number): number {
	const last = times.length - 1;
	if (last < 0 || ms <= times[0]) return positions[0] ?? 0;
	if (ms >= times[last]) return positions[last];
	// The first keyframe later than `ms`; times never decrease.
	let lo = 1;
	let hi = last;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (ms < times[mid]) hi = mid;
		else lo = mid + 1;
	}
	const span = times[lo] - times[lo - 1];
	if (span <= 0) return positions[lo];
	return (
		positions[lo - 1] +
		((positions[lo] - positions[lo - 1]) * (ms - times[lo - 1])) / span
	);
}

/**
 * Returns the last time the track sits at or below `minOffset` and the first
 * time it reaches 0, or infinities for a track that ever decreases.
 */
function restingBounds(
	times: number[],
	positions: number[],
	minOffset: number,
): readonly [before: number, after: number] {
	let before = Number.NEGATIVE_INFINITY;
	let after = Number.POSITIVE_INFINITY;
	for (let i = 0; i < positions.length; i++) {
		if (i > 0 && positions[i] < positions[i - 1]) {
			return [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
		}
		if (positions[i] <= minOffset) before = times[i];
		if (positions[i] >= 0 && after === Number.POSITIVE_INFINITY) {
			after = times[i];
		}
	}
	return [before, after];
}

/**
 * Resamples the keyframes from a moving average of the raw track, which stops
 * at every gap between words. Runs of frames with the same mask collapse to their
 * first and last.
 */
function smoothSweep(
	frames: Keyframe[],
	positions: number[],
	totalDuration: number,
	minOffset: number,
	maskAt: (position: number) => string,
): Keyframe[] {
	if (frames.length < 2 || !(totalDuration > 0)) return frames;
	const times = frames.map((frame) => Number(frame.offset) * totalDuration);
	const [restsBefore, restsAfter] = restingBounds(times, positions, minOffset);
	const averaged = (ms: number) => {
		const firstTap =
			ms - SWEEP_WINDOW_MS / 2 + (SWEEP_WINDOW_MS * 0.5) / SWEEP_TAPS;
		const lastTap =
			ms -
			SWEEP_WINDOW_MS / 2 +
			(SWEEP_WINDOW_MS * (SWEEP_TAPS - 0.5)) / SWEEP_TAPS;
		// Every tap falls on a rest, and maskAt clamps their average to it.
		if (lastTap < restsBefore) return minOffset;
		if (firstTap > restsAfter) return 0;
		let sum = 0;
		for (let i = 0; i < SWEEP_TAPS; i++) {
			sum += trackAt(
				times,
				positions,
				ms - SWEEP_WINDOW_MS / 2 + (SWEEP_WINDOW_MS * (i + 0.5)) / SWEEP_TAPS,
			);
		}
		return sum / SWEEP_TAPS;
	};

	const restingStartMask = maskAt(minOffset);
	const restingEndMask = maskAt(0);
	const out: Keyframe[] = [];
	let lastMask: string | undefined;
	let heldMs: number | undefined;
	const pushSampledKeyframe = (ms: number) => {
		const position = averaged(ms);
		const maskPosition =
			position === minOffset
				? restingStartMask
				: position === 0
					? restingEndMask
					: maskAt(position);
		if (maskPosition === lastMask) {
			heldMs = ms;
			return;
		}
		if (heldMs !== undefined) {
			out.push({
				offset: clamp01(heldMs / totalDuration),
				maskPosition: lastMask,
			});
		}
		heldMs = undefined;
		lastMask = maskPosition;
		out.push({ offset: clamp01(ms / totalDuration), maskPosition });
	};
	for (let ms = 0; ms < totalDuration; ms += SWEEP_STEP_MS)
		pushSampledKeyframe(ms);
	pushSampledKeyframe(totalDuration);
	if (heldMs !== undefined) {
		out.push({
			offset: clamp01(heldMs / totalDuration),
			maskPosition: lastMask,
		});
	}
	return out.length > 1 ? out : frames;
}

/** Cuts the sweep to the span in which the mask moves; delay and fill hold its ends. */
function trimSweep(frames: Keyframe[], totalDuration: number): Sweep {
	const last = frames.length - 1;
	let from = 0;
	while (
		from < last &&
		frames[from + 1].maskPosition === frames[0].maskPosition
	)
		from++;
	let to = last;
	while (to > from && frames[to - 1].maskPosition === frames[last].maskPosition)
		to--;
	const start = Number(frames[from]?.offset ?? 0);
	const span = Number(frames[to]?.offset ?? 0) - start;
	if (!(totalDuration > 0) || !(span > 0)) {
		return { frames, delay: 0, duration: Math.max(totalDuration, 1) };
	}
	return {
		frames: frames.slice(from, to + 1).map((frame) => ({
			...frame,
			offset: clamp01((Number(frame.offset) - start) / span),
		})),
		delay: start * totalDuration,
		duration: span * totalDuration,
	};
}

/**
 * 使用 Web Animations API 为行内所有单词创建逐词点亮的遮罩动画
 *
 * 创建后的动画均处于暂停状态，外部需要根据播放进度进行调度
 */
export class WebMaskAnimator implements LineMaskAnimator {
	private readonly animations: Animation[] = [];
	private readonly totalFadeDuration: number;

	constructor(
		private readonly words: ReadonlyArray<MaskTargetWord>,
		private readonly context: MaskContext,
	) {
		this.totalFadeDuration =
			this.context.lineEndTime - this.context.lineStartTime;
	}

	public apply(): void {
		this.buildAnimations();
	}

	public setCurrentTime(timeRelative: number, isPlaying: boolean): void {
		const t = Math.min(this.totalFadeDuration, timeRelative);
		for (const a of this.animations) {
			seekAnimation(a, t, isPlaying);
		}
	}

	public pause(): void {
		for (const a of this.animations) {
			a.pause();
		}
	}

	private buildAnimations(): void {
		let widthBefore = 0;
		for (const [i, word] of this.words.entries()) {
			const wordEl = word.mainElement;
			if (!wordEl) {
				widthBefore += word.width;
				continue;
			}

			const fadeWidth = narrowedFadeWidth(
				word.height * this.context.wordFadeWidth,
				word.width,
			);
			const rtl = isRTL(word.word);

			this.updateWordMaskStyles(wordEl, word, fadeWidth, rtl);

			const { frames, positions, minOffset, maskAt } =
				this.generateWordKeyframes(word, widthBefore, fadeWidth, rtl);
			const sweep = trimSweep(
				smoothSweep(
					frames,
					positions,
					this.totalFadeDuration,
					minOffset,
					maskAt,
				),
				this.totalFadeDuration,
			);
			widthBefore += word.width;

			try {
				const ani = wordEl.animate(sweep.frames, {
					delay: sweep.delay,
					duration: sweep.duration,
					id: `fade-word-${word.word}-${i}`,
					fill: "both",
				});
				ani.pause();
				this.animations.push(ani);
			} catch (err) {
				console.warn(
					"应用渐变动画发生错误",
					sweep.frames,
					this.totalFadeDuration,
					err,
				);
			}
		}
	}

	/**
	 * 为单个单词 DOM 元素配置 CSS 渐变遮罩样式
	 */
	private updateWordMaskStyles(
		wordEl: HTMLElement,
		word: MaskTargetWord,
		fadeWidth: number,
		rtl: boolean,
	): void {
		const [maskImage, totalAspect] = generateFadeGradient(
			fadeWidth / (word.width + word.padding * 2),
			rtl,
		);

		Object.assign(wordEl.style, {
			maskImage,
			maskRepeat: "no-repeat",
			maskSize: `${totalAspect * 100}% 100%`,
		});
	}

	/**
	 * 推导时间轴并生成单个单词在播放周期内的所有遮罩关键帧
	 */
	private generateWordKeyframes(
		targetWord: MaskTargetWord,
		widthBefore: number,
		fadeWidth: number,
		rtl: boolean,
	): Pick<KeyframeTimelineCursor, "frames" | "positions"> &
		Pick<KeyframeConfig, "minOffset" | "maskAt"> {
		// 计算目标单词的前置累加宽度与有效位移边界
		const widthBeforeSelf = widthBefore + (this.words[0] ? fadeWidth : 0);

		const minOffset = -(targetWord.width + targetWord.padding * 2 + fadeWidth);
		const initialPos =
			-widthBeforeSelf - targetWord.width - targetWord.padding - fadeWidth;

		const maskAt = (position: number) => {
			const clamped = clamp(position, minOffset, 0);
			return `${rtl ? minOffset - clamped : clamped}px 0`;
		};
		const config: KeyframeConfig = { minOffset, fadeWidth, maskAt };
		const cursor: KeyframeTimelineCursor = {
			curPos: initialPos,
			lastPos: initialPos,
			timeOffset: 0,
			lastTime: 0,
			lastTimeStamp: 0,
			frames: [],
			positions: [],
		};

		// 压入起始帧
		this.pushClampedKeyframe(cursor, config);

		// 遍历整行所有音节推进时间线
		for (const [j, otherWord] of this.words.entries()) {
			// 处理单词开始前的停顿区间
			this.advancePauseTimeline(cursor, otherWord.startTime, config);

			// 处理单词播放时的移动区间
			const rubySegments =
				otherWord.ruby?.filter((r) => Boolean(r?.word?.trim())) ?? [];
			if (rubySegments.length > 0) {
				this.advanceRubyWordTimeline(
					cursor,
					otherWord,
					rubySegments,
					config,
					j,
				);
			} else {
				this.advancePlainWordTimeline(cursor, otherWord, config, j);
			}
		}

		return {
			frames: cursor.frames,
			positions: cursor.positions,
			minOffset,
			maskAt,
		};
	}

	private advancePauseTimeline(
		cursor: KeyframeTimelineCursor,
		targetStartTime: number,
		config: KeyframeConfig,
	): void {
		const curTimeStamp = targetStartTime - this.context.lineStartTime;
		const staticDuration = curTimeStamp - cursor.lastTimeStamp;

		if (staticDuration > 0) {
			this.advanceTimelineStep(cursor, config, staticDuration, 0);
		}
		cursor.lastTimeStamp = curTimeStamp;
	}

	/**
	 * 推导带有 Ruby 注音的多音节单词时间线
	 *
	 * 原理是把每个主音节的总宽度均分给 ruby 片段总数，并应用每个 ruby 片段的时间给主音节
	 *
	 * 此功能具有诸多缺陷，如下所示：
	 * 1. 汉字是一个紧凑的表意单位，内部由形旁、声旁或笔画构成，与读音之间不存在从左到右的序列关系，
	 *    像是一个多音节英语单词按连字符分开时间轴和停顿这才有语义
	 * 2. 在主音节中间分时间和停顿会导致用户必须将视线焦点从主音节上移到上方的 ruby
	 *    注音，以寻找音节锚点，显然破坏用户预期
	 * 3. ruby 的注音功能已由逐字音译承担
	 *
	 * 但考虑到功能已进入生产环境，因此保留此功能
	 */
	private advanceRubyWordTimeline(
		cursor: KeyframeTimelineCursor,
		otherWord: MaskTargetWord,
		rubySegments: NonNullable<MaskTargetWord["ruby"]>,
		config: KeyframeConfig,
		wordIndex: number,
	): void {
		const rubyCharCount = rubySegments.reduce(
			(sum, r) => sum + r.word.length,
			0,
		);
		const widthPerChar = otherWord.width / rubyCharCount;
		let charIndex = 0;

		for (const ruby of rubySegments) {
			const rubyStart = Math.max(ruby.startTime, otherWord.startTime);
			const rubyEnd = Math.min(
				Math.max(ruby.endTime, rubyStart),
				otherWord.endTime,
			);

			const rubyStartStamp = rubyStart - this.context.lineStartTime;
			const rubyStaticDuration = rubyStartStamp - cursor.lastTimeStamp;
			if (rubyStaticDuration > 0) {
				this.advanceTimelineStep(cursor, config, rubyStaticDuration, 0);
			}
			cursor.lastTimeStamp = rubyStartStamp;

			const rubyDuration = Math.max(0, rubyEnd - rubyStart);
			const perCharDuration = rubyDuration / ruby.word.length;

			for (let i = 0; i < ruby.word.length; i++) {
				let movePx = widthPerChar;
				if (wordIndex === 0 && charIndex === 0)
					movePx += config.fadeWidth * 1.5;
				if (
					wordIndex === this.words.length - 1 &&
					charIndex === rubyCharCount - 1
				)
					movePx += config.fadeWidth * 0.5;

				this.advanceTimelineStep(cursor, config, perCharDuration, movePx);
				cursor.lastTimeStamp += perCharDuration;
				charIndex++;
			}
		}

		const wordEndStamp = Math.max(
			otherWord.endTime - this.context.lineStartTime,
			cursor.lastTimeStamp,
		);
		const wordTailDuration = wordEndStamp - cursor.lastTimeStamp;
		if (wordTailDuration > 0) {
			this.advanceTimelineStep(cursor, config, wordTailDuration, 0);
		}
		cursor.lastTimeStamp = wordEndStamp;
	}

	private advancePlainWordTimeline(
		cursor: KeyframeTimelineCursor,
		otherWord: MaskTargetWord,
		config: KeyframeConfig,
		wordIndex: number,
	): void {
		const { startTime, endTime, width } = otherWord;
		const fadeDuration = Math.max(0, endTime - startTime);

		let movePx = width;
		if (wordIndex === 0) {
			movePx += config.fadeWidth * 1.5;
		}
		if (wordIndex === this.words.length - 1) {
			movePx += config.fadeWidth * 0.5;
		}

		this.advanceTimelineStep(cursor, config, fadeDuration, movePx);
		cursor.lastTimeStamp += fadeDuration;
	}

	private advanceTimelineStep(
		cursor: KeyframeTimelineCursor,
		config: KeyframeConfig,
		duration: number,
		movePx: number,
	): void {
		cursor.timeOffset += duration / this.totalFadeDuration;
		cursor.curPos += movePx;

		if (duration > 0) {
			this.pushClampedKeyframe(cursor, config);
		}
	}

	private pushClampedKeyframe(
		cursor: KeyframeTimelineCursor,
		{ minOffset, maskAt }: KeyframeConfig,
	): void {
		const moveOffset = cursor.curPos - cursor.lastPos;
		const time = Math.min(1, Math.max(0, cursor.timeOffset));
		const duration = time - cursor.lastTime;
		const msPerPixel = moveOffset !== 0 ? Math.abs(duration / moveOffset) : 0;

		// 穿越左侧不可见边界进入有效视野时，插值一个折点
		if (cursor.curPos > minOffset && cursor.lastPos < minOffset) {
			const staticTime = Math.abs(cursor.lastPos - minOffset) * msPerPixel;
			cursor.frames.push({
				offset: cursor.lastTime + staticTime,
				maskPosition: maskAt(cursor.lastPos),
			});
			cursor.positions.push(minOffset);
		}

		// 穿越右侧越界边界时，插值一个折点
		if (cursor.curPos > 0 && cursor.lastPos < 0) {
			const staticTime = Math.abs(cursor.lastPos) * msPerPixel;
			cursor.frames.push({
				offset: cursor.lastTime + staticTime,
				maskPosition: maskAt(cursor.curPos),
			});
			cursor.positions.push(0);
		}

		cursor.frames.push({
			offset: time,
			maskPosition: maskAt(cursor.curPos),
		});
		cursor.positions.push(cursor.curPos);

		cursor.lastPos = cursor.curPos;
		cursor.lastTime = time;
	}

	public dispose(): void {
		for (const a of this.animations) {
			a.cancel();
		}
		this.animations.length = 0;

		for (const word of this.words) {
			const wordEl = word.mainElement;
			if (wordEl) {
				wordEl.style.removeProperty("mask");
			}
		}
	}
}
