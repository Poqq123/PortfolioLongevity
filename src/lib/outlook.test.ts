import { describe, expect, it } from "vitest";
import { noExtras } from "./extras";
import { describeDuration, describeOutlook, firstChartEvent, spendLimitNote } from "./outlook";

describe("retirement outlook", () => {
  it.each([
    [4_474, "89%", false],
    [4_475, "89.5%", false],
    [4_499, "89.9%", false],
    [4_500, "90%", true],
    [4_501, "90%", true]
  ] as const)("distinguishes the spending target from the rounded duration at %i successes", (count, percent, reached) => {
    const summary = describeOutlook(count / 5_000, 30, 65, "steady");
    expect(summary).toMatchObject({ percent, reached, horizon: "to age 95", endAge: 95, tone: reached ? "good" : "warn" });
    expect(summary.status === "Below").toBe(!reached);
  });

  it("keeps the duration and selected test when no age is given", () => {
    expect(describeOutlook(0, 40, null, "early_bear")).toMatchObject({
      horizon: "40 years", scenario: "Early crash", endAge: null, percent: "0%", tone: "crit"
    });
  });

  it("explains both limits without rounding an unavailable amount onto the slider", () => {
    expect(spendLimitNote(99)).toContain("$100/mo minimum");
    expect(spendLimitNote(100)).toBeNull();
    expect(spendLimitNote(50_000)).toBeNull();
    expect(spendLimitNote(50_001)).toContain("$50k/mo maximum");
  });
});

describe("how long savings last, in words", () => {
  /** A 30-year plan with 55 years of results, from age 65 to 120, or 80 without an age. */
  const words = (months: number, age: number | null = 65, shown = age === null ? 80 : 55) => {
    const { lasts, beside } = describeDuration(months, { years: 30, shown, age });
    return `savings last ${lasts}, ${beside}`;
  };

  it("goes past the plan's end, and falls short of it, by the ages it names", () => {
    expect(words(39 * 12 + 3)).toBe("savings last to age 104, 9 years past the end of your plan");
    expect(words(31 * 12)).toBe("savings last to age 96, 1 year past the end of your plan");
    expect(words(19 * 12 + 11)).toBe("savings last to age 84, 11 years short of your plan");
    expect(words(30 * 12 - 1)).toBe("savings last to age 94, 1 year short of your plan");
    for (const months of [30 * 12, 30 * 12 + 11]) expect(words(months)).toBe("savings last to age 95, all the way through your plan");
  });

  it("counts to the month without an age", () => {
    expect(words(41 * 12 + 3, null)).toBe("savings last 41 yrs 3 mo, 11 yrs 3 mo past the end of your plan");
    expect(words(30 * 12 - 1, null)).toBe("savings last 29 yrs 11 mo, 1 mo short of your plan");
    expect(words(30 * 12, null)).toBe("savings last 30 yrs, all the way through your plan");
  });

  it("doesn't put an end on money that outlasts every year there is", () => {
    expect(words(55 * 12)).toBe("savings last to age 120 or beyond, at least 25 years past the end of your plan");
    // With a younger partner the simulations go on, but nobody lives past 120.
    expect(words(58 * 12)).toBe(words(55 * 12));
    expect(words(80 * 12, null)).toBe("savings last 80 years or more, at least 50 yrs past the end of your plan");
    expect(words(30 * 12, 90, 30)).toBe("savings last to age 120 or beyond, all the way through your plan");
  });

  it("stays true for money that hardly lasts at all", () => {
    expect(words(11)).toBe("savings last 11 mo, 30 years short of your plan");
    expect(words(0)).toBe("savings last less than a month, 30 years short of your plan");
    expect(words(0, null)).toBe("savings last less than a month, 30 yrs short of your plan");
  });
});

describe("upcoming chart event", () => {
  const pension = { name: "Pension", monthly: 1200, from: 3, to: null, rises: true };

  it("combines events at the start of year 3, including a bill paid through year 2", () => {
    expect(firstChartEvent({
      ...noExtras,
      incomes: [pension],
      bills: [{ ...pension, name: "Mortgage", from: 1, to: 2 }],
      costs: [{ name: "Roof", amount: 10000, year: 3 }],
      change: { from: 3, percent: -10 }
    }, 30)).toEqual({ offset: 2, labels: ["Pension starts", "Mortgage ends", "Roof", "Spending changes"] });
  });

  it("uses the first upcoming boundary, ignoring zero amounts and later items", () => {
    expect(firstChartEvent({
      ...noExtras,
      incomes: [{ ...pension, monthly: 0 }, { ...pension, from: 20 }],
      costs: [{ name: "Move", amount: 800, year: 10 }, { name: "Car", amount: 0, year: 2 }]
    }, 10)).toEqual({ offset: 9, labels: ["Move"] });
  });

  it("ignores the start of the plan and events after the final withdrawal", () => {
    expect(firstChartEvent({
      ...noExtras,
      incomes: [{ ...pension, from: 1, to: 30 }],
      costs: [{ name: "Trip", amount: 100, year: 31 }]
    }, 30)).toBeNull();
  });
});
