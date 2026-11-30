import { describe, expect, it } from "vitest";
import { Spring } from "#utils/spring.ts";
import { Duration } from "#utils/time.ts";

const FRAME = Duration.fromMillis(1000 / 60);

const settle = (spring: Spring, frames = 600) => {
	for (let i = 0; i < frames && !spring.isSettled(); i++) spring.update(FRAME);
};

describe("Spring", () => {
	it("settles at its target and holds still", () => {
		const spring = new Spring(0);
		spring.setTargetPosition(100);
		expect(spring.isSettled()).toBe(false);
		settle(spring);
		expect(spring.isSettled()).toBe(true);
		expect(spring.getCurrentPosition()).toBeCloseTo(100, 2);
		const settledAt = spring.getCurrentPosition();
		for (let i = 0; i < 120; i++) spring.update(FRAME);
		expect(spring.getCurrentPosition()).toBe(settledAt);
	});

	it("moves again after a new target", () => {
		const spring = new Spring(0);
		spring.setTargetPosition(100);
		settle(spring);
		spring.setTargetPosition(200);
		spring.update(FRAME);
		expect(spring.getCurrentPosition()).toBeGreaterThan(100);
		settle(spring);
		expect(spring.getCurrentPosition()).toBeCloseTo(200, 2);
	});

	it("holds position through a target's delay, then moves to it", () => {
		const spring = new Spring(100);
		spring.setTargetPosition(0, Duration.fromMillis(200));
		expect(spring.isSettled()).toBe(false);
		spring.update(Duration.fromMillis(100));
		expect(spring.getCurrentPosition()).toBe(100);
		spring.update(Duration.fromMillis(200));
		settle(spring);
		expect(spring.getCurrentPosition()).toBeCloseTo(0, 2);
	});

	it("keeps a queued target through setPosition", () => {
		const spring = new Spring(0);
		spring.setTargetPosition(50, Duration.fromMillis(100));
		spring.setPosition(10);
		expect(spring.isSettled()).toBe(false);
		spring.update(Duration.fromMillis(150));
		settle(spring);
		expect(spring.getCurrentPosition()).toBeCloseTo(50, 2);
	});
});
