import { describe, expect, it } from "vitest";
import { formatSuccess, successVerdict } from "./format";

describe("success verdict", () => {
  it("reads 90% or more as low risk, 75–89% as some risk and below 75% as high risk", () => {
    expect(successVerdict(1)).toEqual({ tone: "good", label: "Low risk" });
    expect(successVerdict(0.9)).toEqual({ tone: "good", label: "Low risk" });
    expect(successVerdict(0.89)).toEqual({ tone: "warn", label: "Some risk" });
    expect(successVerdict(0.75)).toEqual({ tone: "warn", label: "Some risk" });
    expect(successVerdict(0.74)).toEqual({ tone: "crit", label: "High risk" });
    expect(successVerdict(0)).toEqual({ tone: "crit", label: "High risk" });
  });

  it("always agrees with the percentage on screen", () => {
    // Every rate 1,000 simulations can produce, including the ones that sit on a rounding edge.
    for (let successes = 0; successes <= 1_000; successes++) {
      const rate = successes / 1_000;
      const shown = formatSuccess(rate);
      const percent = shown === ">99%" ? 100 : shown === "<1%" ? 0 : Number(shown.replace("%", ""));
      const expected = percent >= 90 ? "good" : percent >= 75 ? "warn" : "crit";
      expect(successVerdict(rate).tone, `${rate} shows as ${shown}`).toBe(expected);
    }
  });
});
