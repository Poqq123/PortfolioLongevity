import { describe, expect, it } from "vitest";
import {
  buildUrlSearch,
  calculateBenchmarks,
  defaults,
  inputConfig,
  inputs,
  parseUrlState,
  project,
  projectRuleComparison,
  rowsToCsv,
  scenarios,
  type ScenarioKey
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

  it("solves exact closed-form max sustainable spend, capital-preserving spend, and 4%/3% rule benchmarks", () => {
    const benchmarks = calculateBenchmarks(defaults);
    expect(benchmarks.standard4PercentSpend).toBe(10_000);
    expect(benchmarks.conservative3PercentSpend).toBe(7_500);

    const atMaxSpend = project({ ...defaults, spend: benchmarks.maxSustainableSpend });
    expect(atMaxSpend.fundedMonths).toBe(defaults.years * 12);
    expect(atMaxSpend.rows[defaults.years].balance.nominal).toBeCloseTo(0, 2);

    const atPreservingSpend = project({ ...defaults, spend: benchmarks.capitalPreservingSpend });
    expect(atPreservingSpend.rows[1].balance.real).toBeCloseTo(defaults.portfolio, 2);
    expect(atPreservingSpend.rows[30].balance.real).toBeCloseTo(defaults.portfolio, 2);
    expect(atPreservingSpend.rows[60].balance.real).toBeCloseTo(defaults.portfolio, 2);
  });

  it("projects Custom Spend, Standard 4% Rule, and Conservative 3% Rule curves", () => {
    const comparison = projectRuleComparison(defaults, "steady");
    expect(comparison.rule4MonthlySpend).toBe(10_000);
    expect(comparison.rule3MonthlySpend).toBe(7_500);
    const customEndReal = comparison.custom.rows[60].balance.real;
    const rule4EndReal = comparison.rule4.rows[60].balance.real;
    const rule3EndReal = comparison.rule3.rows[60].balance.real;
    expect(rule3EndReal).toBeGreaterThan(rule4EndReal);
    expect(rule4EndReal).toBeGreaterThan(customEndReal);
  });

  it("models sequence-of-returns stress scenarios that reduce longevity relative to steady returns", () => {
    // Just under the steady-return maximum (about $12,809/mo here): steady markets carry it
    // the full 60 years, while a rough start runs it dry.
    const highSpend = { portfolio: 3_000_000, spend: 12_500, rate: 8, inflation: 3, years: 60 };
    expect(calculateBenchmarks(highSpend).maxSustainableSpend).toBeGreaterThan(highSpend.spend);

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

  it("rounds the steady max sustainable spend down to a whole dollar that still lasts", () => {
    // Rounding to the nearest dollar ran out in the final month in about half of all inputs.
    for (const portfolio of [150_000, 2_345_000]) {
      for (const rate of [2, 5.5, 9.3]) {
        for (const inflation of [0, 2.7, 5.4]) {
          for (const years of [10, 47, 80]) {
            const values = { ...defaults, portfolio, rate, inflation, years };
            const best = Math.floor(calculateBenchmarks(values).maxSustainableSpend);
            expect(project({ ...values, spend: best }).fullyFunded).toBe(true);
            expect(project({ ...values, spend: best + 1 }).fullyFunded).toBe(false);
          }
        }
      }
    }
  });

  it("works out the max sustainable spend for each market scenario", () => {
    for (const { key } of scenarios) {
      const best = Math.floor(calculateBenchmarks(defaults, key).maxSustainableSpend);
      expect(project({ ...defaults, spend: best }, key).fullyFunded).toBe(true);
      expect(project({ ...defaults, spend: best + 1 }, key).fullyFunded).toBe(false);
    }
    // The steady-returns figure ($12,809) runs out in year 20 of an early crash.
    expect(calculateBenchmarks(defaults, "early_bear").maxSustainableSpend).toBe(8_044);
  });

  it("works out the spend that ends with the starting buying power for each market scenario", () => {
    const endReal = (spend: number, key: ScenarioKey) =>
      project({ ...defaults, spend }, key).rows[defaults.years].balance.real;
    for (const { key } of scenarios) {
      const best = Math.floor(calculateBenchmarks(defaults, key).capitalPreservingSpend);
      expect(best).toBeGreaterThan(0);
      expect(endReal(best, key)).toBeGreaterThanOrEqual(defaults.portfolio);
      expect(endReal(best + 1, key)).toBeLessThan(defaults.portfolio);
    }
    // Ten years at about 2% real can't win back a 28% loss at any spend.
    expect(calculateBenchmarks({ ...defaults, rate: 5, years: 10 }, "early_bear").capitalPreservingSpend).toBe(0);
  });

  it("keeps every spend shortcut inside the spend range at default market assumptions", () => {
    const spend = inputConfig("spend");
    const portfolio = inputConfig("portfolio");
    for (let amount = portfolio.min; amount <= portfolio.max; amount += 50_000) {
      const benchmarks = calculateBenchmarks({ ...defaults, portfolio: amount });
      // Each shortcut's value as the panel sets it.
      const shortcuts = [
        Math.round(benchmarks.conservative3PercentSpend),
        Math.round(benchmarks.standard4PercentSpend),
        Math.floor(benchmarks.capitalPreservingSpend),
        Math.floor(benchmarks.maxSustainableSpend)
      ];
      for (const value of shortcuts) {
        expect(value).toBeGreaterThanOrEqual(spend.min);
        expect(value).toBeLessThanOrEqual(spend.max);
      }
    }
  });

  it("round-trips URL query parameters and generates CSV rows with 4% and 3% rule columns", () => {
    const custom = { portfolio: 2_500_000, spend: 10_500, rate: 7.5, volatility: 14.5, inflation: 2.8, years: 45 };
    const search = buildUrlSearch(custom, "real", "early_bear", 123_456);
    const parsed = parseUrlState(search);
    expect(parsed.values).toEqual(custom);
    expect(parsed.basis).toBe("real");
    expect(parsed.scenario).toBe("early_bear");
    expect(parsed.seed).toBe(123_456);
    // Future dollars must survive a shared link too, not fall back to the app's default basis.
    expect(parseUrlState(buildUrlSearch(custom, "nominal", "steady", 0)).basis).toBe("nominal");

    const comparison = projectRuleComparison(custom, "early_bear");
    const csv = rowsToCsv(comparison.custom.rows, "real", comparison.rule4.rows, comparison.rule3.rows);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(custom.years + 2);
    expect(lines[0]).toContain("Standard 4% Rule Ending Balance");
    expect(lines[0]).toContain("Conservative 3% Rule Ending Balance");
  });

  it("reads links made before volatility and the seed existed, and ignores seeds that aren't 32-bit whole numbers", () => {
    const old = parseUrlState("?p=2500000&s=10500&r=7.5&i=2.8&y=45&basis=real");
    expect(old.values).toEqual({ portfolio: 2_500_000, spend: 10_500, rate: 7.5, volatility: defaults.volatility, inflation: 2.8, years: 45 });
    expect(old.seed).toBeUndefined();
    expect(parseUrlState("?v=99").values.volatility).toBe(25);
    expect(parseUrlState("?seed=4294967295").seed).toBe(4_294_967_295);
    for (const bad of ["-1", "1.5", "abc", "4294967296", "", "1e3", "12345678901"]) {
      expect(parseUrlState(`?seed=${bad}`).seed).toBeUndefined();
    }
  });
});
