import { describe, expect, it } from "vitest";
import { MIXES, mixOf } from "./mix";
import { clampInput, defaults } from "./projection";

describe("stock and bond mixes", () => {
  it("fit the sliders exactly, so picking one is recognised afterwards", () => {
    for (const mix of MIXES) {
      expect(clampInput("rate", mix.rate)).toBe(mix.rate);
      expect(clampInput("volatility", mix.volatility)).toBe(mix.volatility);
      expect(mixOf(mix)).toBe(mix);
    }
  });

  it("earn more and swing harder with more stocks", () => {
    MIXES.slice(1).forEach((mix, index) => {
      expect(mix.stocks).toBeGreaterThan(MIXES[index].stocks);
      expect(mix.rate).toBeGreaterThan(MIXES[index].rate);
      expect(mix.volatility).toBeGreaterThan(MIXES[index].volatility);
    });
  });

  it("aren't claimed for returns that were set another way", () => {
    expect(mixOf(defaults)).toBeUndefined();
    expect(mixOf({ rate: 8.3, volatility: 12 })).toBeUndefined();
  });
});
