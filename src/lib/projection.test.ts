import { describe, expect, it } from "vitest";
import {
  buildUrlSearch,
  calculateBenchmarks,
  defaults,
  inputs,
  parseUrlState,
  project,
  rowsToCsv
} from "./projection";

describe("portfolio projection", () => {
  it("funds all 720 default withdrawals and reconciles the monthly model with an annual annuity calculation", () => {
    const result = project(defaults);
    const monthly = (1.08 ** (1 / 12)) - 1;
    const firstYearCashFlow = 12_000 * .08 / monthly;
    const terminalValue = 3_000_000 * 1.08 ** 60 - firstYearCashFlow * (1.08 ** 60 - 1.03 ** 60) / (.08 - .03);
    expect(result.rows).toHaveLength(61);
    expect(result.fundedMonths).toBe(720);
    expect(result.rows[60].balance.nominal).toBeCloseTo(terminalValue, 3);
    expect(result.rows[60].balance.real).toBeCloseTo(terminalValue / 1.03 ** 60, 3);
    expect(result.rows[1].withdrawn.nominal).toBe(144000);
    expect(result.rows[2].withdrawn.nominal).toBeCloseTo(148320, 4);
  });

  it("counts only fully covered months, pays the last partial amount and keeps a zero balance", () => {
    const result = project({ ...defaults, portfolio: 1_000_000, spend: 24_000, rate: 0, inflation: 0 });
    expect(result.fundedMonths).toBe(41);
    expect(result.fullyFunded).toBe(false);
    expect(result.depletionYear).toBe(4);
    expect(result.depletionMonthInYear).toBe(6);
    expect(result.total).toEqual({ nominal: 1_000_000, real: 1_000_000 });
    expect(result.rows[4].withdrawn.nominal).toBe(136_000);
    expect(result.rows[4].depletedMonth).toBe(6);
    expect(result.rows[5].withdrawn.nominal).toBe(0);
    expect(result.rows[60].balance.nominal).toBe(0);
  });

  it("counts the horizon as funded when the last withdrawal exactly exhausts the portfolio", () => {
    const result = project({ portfolio: 1_200_000, spend: 10_000, years: 10, rate: 0, inflation: 0 });
    expect(result.fundedMonths).toBe(120);
    expect(result.fullyFunded).toBe(true);
    expect(result.rows[10].balance.real).toBe(0);
  });

  it("returns finite nonnegative balances for every combination of slider endpoints", () => {
    for (let mask = 0; mask < 2 ** inputs.length; mask++) {
      const values = { ...defaults };
      inputs.forEach((input, bit) => { values[input.key] = mask & (1 << bit) ? input.max : input.min; });
      const result = project(values);
      expect(result.rows).toHaveLength(values.years + 1);
      expect(result.rows.every(row => Object.values(row.balance).every(v => Number.isFinite(v) && v >= 0))).toBe(true);
      expect(result.fundedMonths).toBeLessThanOrEqual(12 * values.years);
    }
  });

  it("solves exact closed-form max sustainable spend and capital-preserving spend benchmarks", () => {
    const benchmarks = calculateBenchmarks(defaults);
    const atMaxSpend = project({ ...defaults, spend: benchmarks.maxSustainableSpend });
    expect(atMaxSpend.fundedMonths).toBe(defaults.years * 12);
    expect(atMaxSpend.rows[defaults.years].balance.nominal).toBeCloseTo(0, 2);

    const atPreservingSpend = project({ ...defaults, spend: benchmarks.capitalPreservingSpend });
    expect(atPreservingSpend.rows[1].balance.real).toBeCloseTo(defaults.portfolio, 2);
    expect(atPreservingSpend.rows[30].balance.real).toBeCloseTo(defaults.portfolio, 2);
    expect(atPreservingSpend.rows[60].balance.real).toBeCloseTo(defaults.portfolio, 2);
  });

  it("models sequence-of-returns stress scenarios that reduce longevity relative to steady returns", () => {
    const highSpend = { ...defaults, portfolio: 3_000_000, spend: 13_500 };
    const steady = project(highSpend, "steady");
    const earlyBear = project(highSpend, "early_bear");
    const stagflation = project(highSpend, "stagflation");
    const lostDecade = project(highSpend, "lost_decade");

    expect(steady.fullyFunded).toBe(true);
    expect(earlyBear.fullyFunded).toBe(false);
    expect(earlyBear.fundedMonths).toBeLessThan(steady.fundedMonths);
    expect(stagflation.fundedMonths).toBeLessThan(steady.fundedMonths);
    expect(lostDecade.fundedMonths).toBeLessThan(steady.fundedMonths);
  });

  it("round-trips URL query parameters and generates CSV rows", () => {
    const custom = { portfolio: 2_500_000, spend: 10_500, rate: 7.5, inflation: 2.8, years: 45 };
    const search = buildUrlSearch(custom, "real", "early_bear");
    const parsed = parseUrlState(search);
    expect(parsed.values).toEqual(custom);
    expect(parsed.basis).toBe("real");
    expect(parsed.scenario).toBe("early_bear");

    const projection = project(custom, "early_bear");
    const csv = rowsToCsv(projection.rows, "real");
    const lines = csv.split("\n");
    expect(lines).toHaveLength(custom.years + 2);
    expect(lines[0]).toContain("Starting Balance (Today's Dollars (Real))");
    expect(lines[1]).toContain("Start,2500000,10500,0,0,2500000,\"Initial\"");
  });
});
