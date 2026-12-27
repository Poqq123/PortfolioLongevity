import { describe, expect, it } from "vitest";
import { YEARS } from "./history";
import { closestMix, MIXES, mixOf } from "./mix";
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

  it("are forecast to earn less than they have, and what the yearly returns come to at J.P. Morgan's forecasts", () => {
    const compound = (returns: readonly number[]) => Math.exp(returns.reduce((sum, value) => sum + Math.log(1 + value), 0) / returns.length);
    /** One column of the yearly returns, moved so it compounds at this many percent. */
    const movedTo = (column: 0 | 1, percent: number) => {
      const returns = YEARS.map(year => year[column] / 100);
      const factor = (1 + percent / 100) / compound(returns);
      return returns.map(value => (1 + value) * factor - 1);
    };
    const stocks = movedTo(0, 7.5);
    const bonds = movedTo(1, 4.6);
    for (const mix of MIXES) {
      const share = mix.stocks / 100;
      const worked = (compound(stocks.map((value, year) => value * share + bonds[year] * (1 - share))) - 1) * 100;
      expect(mix.forecast).toBeLessThan(mix.rate);
      expect(clampInput("rate", mix.forecast)).toBe(mix.forecast);
      // 60/40 is the published 7.0%, a little above what its parts come to.
      if (mix.stocks === 60) expect(mix.forecast - worked).toBeCloseTo(0.15, 1);
      else expect(mix.forecast).toBe(Math.round(worked * 10) / 10);
    }
  });

  it("are matched to a plan by how hard it swings", () => {
    for (const mix of MIXES) expect(closestMix(mix.volatility)).toBe(mix);
    expect(closestMix(defaults.volatility).stocks).toBe(60);
    expect(closestMix(0).stocks).toBe(20);
    expect(closestMix(30).stocks).toBe(100);
  });
});
