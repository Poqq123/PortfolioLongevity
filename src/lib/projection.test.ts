import { describe, expect, it } from "vitest";
import {
  buildUrlSearch,
  calculateBenchmarks,
  defaults,
  hasUrlState,
  inputConfig,
  inputs,
  inputKind,
  parseAmount,
  parseUrlState,
  priceLevels,
  project,
  projectRuleComparison,
  rowsToCsv,
  runWithdrawals,
  scenarios,
  type Guardrails,
  type ScenarioKey,
  type YearPoint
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

    // With the odds, each year also gets the chance the money lasts to its end.
    expect(lines[0]).not.toContain("Chance It Lasts");
    const odds = comparison.custom.rows.map(row => 1 - row.year / 100);
    const cells = rowsToCsv(comparison.custom.rows, "real", undefined, undefined, odds).split("\n").map(line => line.split(","));
    const column = cells[0].findIndex(name => name.includes("Chance It Lasts (% of simulated markets)"));
    expect([cells[1], cells[11], cells[46]].map(line => line[column])).toEqual(["100.00", "90.00", "55.00"]);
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

  it("tells links to a plan apart from other query strings", () => {
    expect(hasUrlState("")).toBe(false);
    expect(hasUrlState("?utm_source=newsletter&ref=abc")).toBe(false);
    expect(hasUrlState(buildUrlSearch(defaults, "real", "steady", 1))).toBe(true);
    for (const key of ["p", "s", "r", "v", "i", "y", "basis", "scenario", "seed", "cut"]) {
      expect(hasUrlState(`?${key}=1`)).toBe(true);
    }
  });

  it("carries guardrails in links only when they're on, and keeps the deepest cut on the slider", () => {
    const search = buildUrlSearch(defaults, "real", "steady", 1, { maxCut: 35 });
    expect(search).toContain("cut=35");
    expect(parseUrlState(search).guardrails).toEqual({ maxCut: 35 });
    expect(buildUrlSearch(defaults, "real", "steady", 1)).not.toContain("cut");
    // Links made before guardrails existed, or without them, keep spending fixed.
    expect(parseUrlState("?p=2500000&s=10500").guardrails).toBeUndefined();
    for (const bad of ["", "abc", "  "]) expect(parseUrlState(`?cut=${bad}`).guardrails).toBeUndefined();
    expect(parseUrlState("?cut=99").guardrails).toEqual({ maxCut: 50 });
    expect(parseUrlState("?cut=0").guardrails).toEqual({ maxCut: 5 });
    expect(parseUrlState("?cut=22").guardrails).toEqual({ maxCut: 20 });
  });
});

describe("guardrails", () => {
  // $1M at $4,000/mo: a 4.8% starting withdrawal rate, with 3% inflation.
  const plan = { portfolio: 1_000_000, spend: 4_000 };

  /** Runs the plan through markets that earn `returns` (percent) in successive years. */
  function run(returns: number[], guardrails: Guardrails | null = { maxCut: 20 }) {
    const years = returns.length;
    const growth = Float64Array.from(returns, rate => (1 + rate / 100) ** (1 / 12));
    const rows: YearPoint[] = [];
    const outcome = runWithdrawals({ ...plan, years, guardrails }, { growth, priceLevel: priceLevels(3, years, "steady") }, { rows });
    // rows[0] is year 1.
    return { rows, outcome, nominal: rows.map(row => row.monthlySpend.nominal), real: rows.map(row => row.monthlySpend.real) };
  }

  it("change nothing when markets keep the withdrawal rate near where it started", () => {
    // 8% a year about covers spending plus inflation, so the rate barely moves in 30 years.
    const steady = Array(30).fill(8);
    const fixed = run(steady, null);
    const flexible = run(steady);
    expect(flexible.rows).toEqual(fixed.rows);
    expect(flexible.outcome).toEqual(fixed.outcome);
    expect(fixed.outcome.lowestSpend).toBe(1);
  });

  it("skip the inflation raise after a losing year when the withdrawal rate is above where it started", () => {
    // A 1% loss lifts the rate to about 5.2%, above the start but short of the 5.76% that calls for a cut.
    const { nominal, real } = run([-1, 7, 7, 7, 7]);
    expect(nominal[1]).toBeCloseTo(nominal[0], 9);
    expect(real[1]).toBeCloseTo(4_000 / 1.03, 6);
    // The next good year brings the inflation raise back, from the lower level.
    expect(nominal[2]).toBeCloseTo(nominal[1] * 1.03, 6);
  });

  it("cut spending 10% when the withdrawal rate climbs more than 20% above where it started", () => {
    // A 20% loss lifts the rate to about 6.4%: the raise is skipped and spending is cut. The horizon is
    // 30 years, since there are no cuts in the final 15.
    const { nominal, real } = run([-20, ...Array(29).fill(7)]);
    expect(nominal[1]).toBeCloseTo(nominal[0] * 0.9, 9);
    expect(real[1]).toBeCloseTo((4_000 * 0.9) / 1.03, 6);
  });

  it("raise spending 10% when the withdrawal rate falls more than 20% below where it started", () => {
    // A 40% gain drops the rate to about 3.7%.
    const { nominal } = run([40, 7, 7, 7, 7]);
    expect(nominal[1]).toBeCloseTo(4_000 * 1.03 * 1.1, 6);
  });

  it("never cut below the deepest cut, and report how low spending went", () => {
    const crash = [-20, -20, -20, -20, -20, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7];
    for (const maxCut of [10, 20, 35]) {
      const { real, outcome } = run(crash, { maxCut });
      const floor = 4_000 * (1 - maxCut / 100);
      real.forEach(amount => expect(amount).toBeGreaterThanOrEqual(floor - 1e-9));
      expect(Math.min(...real)).toBeCloseTo(floor, 9);
      expect(outcome.lowestSpend).toBeCloseTo(1 - maxCut / 100, 12);
    }
  });

  it("make no cuts in the final 15 years", () => {
    // Twenty years of losses: cuts can come in years 2 to 5 only. After that, spending still skips
    // inflation raises, so it stays flat in future dollars (or rises once it sits on the floor), but never falls.
    const { nominal } = run(Array(20).fill(-15), { maxCut: 50 });
    expect(nominal[1]).toBeLessThan(nominal[0]);
    for (let year = 6; year <= 20; year++) {
      expect(nominal[year - 1]).toBeGreaterThanOrEqual(nominal[year - 2] * (1 - 1e-12));
    }
  });

  it("work out spend limits that hold with guardrails, and allow more than fixed spending", () => {
    const guardrails = { maxCut: 20 };
    for (const { key } of scenarios) {
      const fixed = calculateBenchmarks(defaults, key);
      const flexible = calculateBenchmarks(defaults, key, guardrails);
      const best = Math.floor(flexible.maxSustainableSpend);
      expect(project({ ...defaults, spend: best }, key, guardrails).fullyFunded).toBe(true);
      expect(project({ ...defaults, spend: best + 1 }, key, guardrails).fullyFunded).toBe(false);
      expect(best).toBeGreaterThan(Math.floor(fixed.maxSustainableSpend));

      const endReal = (spend: number) => project({ ...defaults, spend }, key, guardrails).rows[defaults.years].balance.real;
      const preserve = Math.floor(flexible.capitalPreservingSpend);
      expect(endReal(preserve)).toBeGreaterThanOrEqual(defaults.portfolio);
      expect(endReal(preserve + 1)).toBeLessThan(defaults.portfolio);
    }
  });
});

describe("typed amounts", () => {
  it("reads dollar amounts written in thousands or millions", () => {
    const readings: [string, number][] = [
      ["1.5M", 1_500_000], ["$1.5m", 1_500_000], ["2 million", 2_000_000], ["250k", 250_000], ["$1,500,000", 1_500_000],
      ["1500000", 1_500_000], [".5M", 500_000], ["1.5", 1.5], ["-500", -500], ["-$500", -500], ["\u2212500", -500]
    ];
    for (const [text, amount] of readings) expect(parseAmount("money", text), text).toBeCloseTo(amount, 6);
    expect(parseAmount("money", "$7.5k/mo")).toBe(7_500);
  });

  it("reads percentages and years with or without their unit", () => {
    expect(parseAmount("percent", "7.5%")).toBe(7.5);
    expect(parseAmount("percent", "7.5")).toBe(7.5);
    expect(parseAmount("years", "30 years")).toBe(30);
    expect(parseAmount("years", "30")).toBe(30);
  });

  it("refuses text it can't read for certain", () => {
    for (const text of ["", "abc", "$", "1.5B", "1,5", "1.2.3", "12abc", "1-2", "1e6"]) {
      expect(parseAmount("money", text), text).toBeNull();
    }
    expect(parseAmount("percent", "7k")).toBeNull();
    expect(parseAmount("years", "$30")).toBeNull();
  });

  it("reads back every value a box can start editing from", () => {
    for (const { key, min, max, initial } of inputs) {
      for (const value of [min, initial, max]) expect(parseAmount(inputKind(key), String(value))).toBe(value);
    }
  });
});
