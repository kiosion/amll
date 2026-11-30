/**
 * Moves `animation` to `time`, relative to its line's start, and plays it when
 * `shouldPlay` and the effect has not ended. A playing seek to a negative time
 * sets `startTime` instead, because `play()` rewinds a negative current time to 0.
 */
export function seekAnimation(
	animation: Animation,
	time: number,
	shouldPlay: boolean,
): void {
	animation.playbackRate = 1;
	const timing = animation.effect?.getComputedTiming();
	const endTime = Number(timing?.delay ?? 0) + Number(timing?.duration ?? 0);
	const timelineTime = document.timeline?.currentTime;

	if (shouldPlay && time < 0 && typeof timelineTime === "number") {
		animation.startTime = timelineTime - time;
		return;
	}

	animation.currentTime = time;
	if (shouldPlay && time < endTime) animation.play();
	else animation.pause();
}
