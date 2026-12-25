import { describe, expect, it } from "vitest";
import { noExtras, type Extras } from "./extras";
import { outcomeOf } from "./outcome";
import { project } from "./projection";
import { drawNormals } from "./simulation";
import { defaultSettings, type PlanSettings } from "./storage";
import { carryForward, fitHorizon, mostYears, plannedSpend, trackPlan, whyNotOnScreen, yearsSince } from "./track";

const draws = drawNormals(1);
const plan: PlanSettings = {
  ...defaultSettings,
  values: { portfolio: 1_000_000, spend: 4_000, rate: 7, volatility: 12, inflation: 3, years: 30 }
};
const busy: Extras = {
  fee: 0.4,
  tax: 10,
  incomes: [
    { name: "Social Security", monthly: 1_800, from: 8, to: null, rises: true },
    { name: "Pension", monthly: 600, from: 1, to: null, rises: false },
    { name: "Work", monthly: 1_500, from: 1, to: 3, rises: true }
  ],
  bills: [{ name: "Mortgage", monthly: 900, from: 1, to: 9, rises: false }],
  change: { percent: -15, from: 12 },
  costs: [{ name: "Car", amount: 30_000, year: 2 }, { name: "Roof", amount: 25_000, year: 10 }]
};

describe("how long ago a plan was saved", () => {
  const saved = Date.UTC(2025, 11, 25);
  it("counts whole years, and a check up to a month early", () => {
    expect(yearsSince(saved, saved)).toBe(0);
    expect(yearsSince(saved, Date.UTC(2026, 9, 25))).toBe(0);
    expect(yearsSince(saved, Date.UTC(2026, 11, 5))).toBe(1);
    expect(yearsSince(saved, Date.UTC(2028, 5, 25))).toBe(2);
  });

  it("is none for a plan without a date, or one from the future", () => {
    expect(yearsSince(0, saved)).toBe(0);
    expect(yearsSince(saved, saved - 1e12)).toBe(0);
  });

  it("leaves at least a year of the plan, and an age it can start from", () => {
    expect(mostYears(plan)).toBe(29);
    expect(mostYears({ ...plan, ages: { you: 85, partner: null } })).toBe(15);
  });
});

describe("what's left of a plan", () => {
  it("is the same plan in its first year, without the stress scenario", () => {
    const start = { years: 0, balance: 1_000_000, spend: 4_000 };
    const full = { ...plan, extras: busy, scenario: "early_bear" as const, ages: { you: 60, partner: 58 } };
    expect(plannedSpend(full, 0)).toBe(4_000);
    expect(carryForward(full, start)).toEqual({ ...full, scenario: "steady" });
  });

  it("keeps everything at its date, raised by the plan's inflation where it rises", () => {
    const price = 1.03 ** 5;
    const { values, extras, ages } = carryForward({ ...plan, extras: busy, ages: { you: 60, partner: 58 } }, { years: 5, balance: 900_000, spend: 4_600 });
    expect(values).toEqual({ ...plan.values, portfolio: 900_000, spend: 4_600, years: 25 });
    expect(ages).toEqual({ you: 65, partner: 63 });
    expect(extras.incomes).toEqual([
      { ...busy.incomes[0], monthly: Math.round(1_800 * price), from: 3 },
      busy.incomes[1]
    ]);
    expect(extras.bills).toEqual([{ ...busy.bills[0], to: 4 }]);
    expect(extras.change).toEqual({ percent: -15, from: 7 });
    expect(extras.costs).toEqual([{ name: "Roof", amount: Math.round(25_000 * price), year: 5 }]);
  });

  it("counts a later change in spending once: in the planned spend when it has begun, and ahead until then", () => {
    const later = { ...plan, extras: busy };
    expect(plannedSpend(later, 10)).toBe(Math.round(4_000 * 1.03 ** 10));
    expect(carryForward(later, { years: 10, balance: 1, spend: 1 }).extras.change).toEqual({ percent: -15, from: 2 });
    expect(plannedSpend(later, 11)).toBe(Math.round(4_000 * 1.03 ** 11 * 0.85));
    expect(carryForward(later, { years: 11, balance: 1, spend: 1 }).extras.change).toBeNull();
  });

  it("runs out when the plan would have, if everything has gone as planned", () => {
    for (const extras of [noExtras, busy]) {
      const from = { ...plan, extras, values: { ...plan.values, spend: extras === busy ? 8_000 : 6_500 } };
      const whole = project(from.values, "steady", null, extras);
      expect(whole.fullyFunded).toBe(false);
      for (const years of [1, 4, 9]) {
        const left = carryForward(from, { years, balance: whole.rows[years].balance.nominal, spend: plannedSpend(from, years) });
        expect(left.values.years).toBe(30 - years);
        const { fundedMonths } = project(left.values, "steady", null, left.extras);
        expect(Math.abs(fundedMonths - (whole.fundedMonths - 12 * years))).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("the check", () => {
  const at = (balance: number, years = 5, from = plan) => trackPlan(from, { years, balance, spend: plannedSpend(from, years) }, draws);

  it("starts from the plan's own odds", () => {
    const { before, now, expected } = at(1_000_000, 0);
    expect(expected).toBeNull();
    expect(now).toEqual(outcomeOf(plan, draws));
    expect(before).toBe(now.successRate);
  });

  it("puts a balance where it belongs among the simulated markets", () => {
    const { expected } = at(1_000_000);
    if (!expected) throw new Error("Five years in, there's something to expect.");
    const { p10, p50, p90 } = expected;
    expect(p10).toBeLessThan(p50);
    expect(p50).toBeLessThan(p90);
    expect(at(p50).expected).toMatchObject({ position: "on", beats: 0.5 });
    expect(at(p10).expected).toMatchObject({ position: "behind", beats: 0.1 });
    expect(at(p90).expected).toMatchObject({ position: "ahead", beats: 0.9 });
  });

  it("gives better odds from here with more money, and allows more spending", () => {
    const [less, more] = [at(800_000).now, at(1_300_000).now];
    expect(more.successRate).toBeGreaterThan(less.successRate);
    expect(more.successSpend).toBeGreaterThan(less.successSpend);
  });

  it("is on track at 0% volatility when it went as planned", () => {
    const calm: PlanSettings = { ...plan, model: "steady", values: { ...plan.values, volatility: 0 } };
    const { rows } = project(calm.values);
    expect(at(rows[5].balance.nominal, 5, calm).expected?.position).toBe("on");
  });

  it("works with guardrails, income, tax, and in the last year", () => {
    const full: PlanSettings = { ...plan, extras: busy, flexible: true, ages: { you: 60, partner: null } };
    for (const years of [1, 29]) {
      const { now } = at(500_000, years, full);
      expect(now.successRate).toBeGreaterThan(0);
      expect(now.lifetime).toBeGreaterThan(0);
    }
  });
});

describe("going on from a check", () => {
  it("needs savings and spending a plan can hold", () => {
    const left = (balance: number, spend = 4_000) => carryForward(plan, { years: 3, balance, spend });
    expect(whyNotOnScreen(left(900_000))).toBeNull();
    expect(whyNotOnScreen(left(50_000))).toContain("$100k");
    expect(whyNotOnScreen(left(12_000_000))).toContain("$10M");
    expect(whyNotOnScreen(left(900_000, 60_000))).toContain("$50k");
  });

  it("runs for at least the shortest horizon", () => {
    expect(fitHorizon(carryForward(plan, { years: 25, balance: 500_000, spend: 4_000 })).values.years).toBe(10);
    expect(fitHorizon(carryForward(plan, { years: 5, balance: 500_000, spend: 4_000 })).values.years).toBe(25);
  });
});
