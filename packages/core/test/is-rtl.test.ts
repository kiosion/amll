import { describe, expect, it } from "vitest";
import { isRTL } from "#utils/is-rtl.ts";

describe("isRTL", () => {
	it("decides direction from the first strong directional character", () => {
		expect(isRTL("مرحبا")).toBe(true);
		expect(isRTL("שלום")).toBe(true);
		expect(isRTL("«مرحبا")).toBe(true);
		expect(isRTL("1 مرحبا")).toBe(true);
		expect(isRTL("hello")).toBe(false);
		expect(isRTL("你好")).toBe(false);
		expect(isRTL("hello مرحبا")).toBe(false);
	});

	it("treats a word with no strong character as left to right", () => {
		expect(isRTL("")).toBe(false);
		expect(isRTL("...")).toBe(false);
		expect(isRTL("123")).toBe(false);
	});
});
