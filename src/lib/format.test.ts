import { describe, expect, it } from "vitest";
import { countOf, formatRate, formatSuccess, formatTargetRate, spendGuidance, successVerdict, targetVerdict } from "./format";
import { SIMULATION_PATHS } from "./simulation";

describe("success verdict", () => {
  it("reads 90% or more as low risk, 75–89% as some risk and below 75% as high risk", () => {
    expect(successVerdict(1)).toEqual({ tone: "good", label: "Low risk" });
    expect(successVerdict(0.9)).toEqual({ tone: "good", label: "Low risk" });
    expect(successVerdict(0.89)).toEqual({ tone: "warn", label: "Some risk" });
    expect(successVerdict(0.75)).toEqual({ tone: "warn", label: "Some risk" });
    expect(successVerdict(0.74)).toEqual({ tone: "crit", label: "High risk" });
    expect(successVerdict(0)).toEqual({ tone: "crit", label: "High risk" });
  });

  it("uses exact thresholds independent of rounding", () => {
    // Every rate the simulations can produce, including the ones that sit on a rounding edge.
    for (let successes = 0; successes <= SIMULATION_PATHS; successes++) {
      const rate = successes / SIMULATION_PATHS;
      const shown = formatSuccess(rate);
      const percent = shown === ">99%" ? 100 : shown === "<1%" ? 0 : Number(shown.replace("%", ""));
      expect(Math.abs(percent - rate*100)).toBeLessThanOrEqual(1);
      const expected = rate >= .9 ? "good" : rate >= .75 ? "warn" : "crit";
      expect(successVerdict(rate).tone, `${rate} shows as ${shown}`).toBe(expected);
    }
  });

  it("never shows odds that miss the 90% spending target as 90%", () => {
    for (const paths of [1_000, SIMULATION_PATHS]) {
      for (let successes = 0.895 * paths; successes < 0.9 * paths; successes++) {
        const rate = successes / paths;
        // Tenths of a percent, rounded down without any fractions.
        expect(formatTargetRate(rate)).toBe(`89.${Math.floor((successes * 1_000) / paths) - 890}%`);
        expect(targetVerdict(rate)).toEqual({ tone: "warn", label: "Below target" });
      }
    }
    expect([4_474, 4_475, 4_499, 4_500].map(successes => formatTargetRate(successes / 5_000))).toEqual(["89%", "89.5%", "89.9%", "90%"]);
  });
});

describe("spend guidance", () => {
  const base = { successRate: 0.95, withdrawalRate: 3, spend: 7_500, maxSustainableSpend: 12_000, horizonYears: 60, context: "" };

  it("doesn't call a 3% withdrawal safe when the simulations say otherwise", () => {
    const risky = spendGuidance({ ...base, successRate: 0.554, maxSustainableSpend: 8_889 });
    expect(risky.tone).toBe("crit");
    expect(risky.text).toBe("At or below the 3% rule. Lasts all 60 years in 55% of simulated markets, too few to rely on.");
    expect(spendGuidance(base).text).toContain("a wide margin of safety");
  });

  it("always takes its tone from the success rate, wherever the spending sits", () => {
    for (const successRate of [0, 0.5, 0.74, 0.75, 0.89, 0.9, 1]) {
      for (const [withdrawalRate, spend] of [[2, 5_000], [3.5, 8_750], [3.5, 11_500], [4.8, 12_000], [6, 15_000]]) {
        const { tone } = spendGuidance({ ...base, successRate, withdrawalRate, spend });
        expect(tone).toBe(successVerdict(successRate).tone);
      }
    }
  });

  it("doesn't measure spending that income covers against the rules", () => {
    expect(spendGuidance({ ...base, withdrawalRate: 0 }).text).toMatch(/^Your income covers all of it\. Lasts all 60 years/);
    expect(spendGuidance({ ...base, withdrawalRate: 0, spend: 12_001 }).text).toMatch(/^Above the max sustainable rate\./);
    expect([formatRate(0), formatRate(4.7996), formatRate(Infinity)]).toEqual(["0.00%", "4.80%", "over 100%"]);
  });

  it("names the limit's scenario once spending passes it by a dollar", () => {
    const context = " in the Early crash scenario";
    expect(spendGuidance({ ...base, spend: 12_001, context }).text).toMatch(/^Above the max sustainable rate in the Early crash scenario\./);
    expect(spendGuidance({ ...base, spend: 12_000, context }).text).toMatch(/^Close to the max sustainable rate in the Early crash scenario\./);
  });
});

describe("counts", () => {
  it("only take an s when there isn’t exactly one", () => {
    expect([0, 1, 2, 2404].map(count => countOf(count, "run"))).toEqual(["0 runs", "1 run", "2 runs", "2,404 runs"]);
  });
});
