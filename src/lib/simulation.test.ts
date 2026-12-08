import { describe, expect, it } from "vitest";
import {
  calculateBenchmarks,
  defaults,
  inputs,
  project,
  runWithdrawals,
  scenarios,
  type Assumptions,
  type ScenarioKey
} from "./projection";
import {
  balanceBands,
  drawNormals,
  fundedMonthsPercentile,
  logVolatility,
  mulberry32,
  runSimulation,
  searchSpendForSuccess,
  simulateMarkets,
  SIMULATION_PATHS,
  spendForSuccess,
  spendingCuts,
  successAt,
  sustainableSpends
} from "./simulation";

/** Plans that run from comfortable to stretched, with a stress scenario each. */
const SPEND_CASES: [Assumptions, ScenarioKey][] = [
  [defaults, "steady"],
  [{ ...defaults, volatility: 25, years: 40 }, "early_bear"],
  [{ ...defaults, rate: 5, volatility: 6, inflation: 4 }, "stagflation"],
  [{ portfolio: 800_000, spend: 3_000, rate: 6.5, volatility: 15, inflation: 2.5, years: 80 }, "lost_decade"]
];

function simulatePlan(values: Assumptions, seed: number, scenario: ScenarioKey = "steady", paths = SIMULATION_PATHS) {
  const markets = simulateMarkets(drawNormals(seed, paths), values, scenario);
  const run = runSimulation(markets, values.portfolio, values.spend, { recordBalances: true });
  return { markets, run, bands: balanceBands(run) };
}

describe("seeded random numbers", () => {
  it("matches the reference mulberry32 sequence and stays in [0, 1)", () => {
    // The widely published version, which lets its state grow past 32 bits.
    function reference(a: number) {
      return () => {
        let t = (a += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    for (const seed of [0, 1, 42, 0xffff_ffff]) {
      const ours = mulberry32(seed);
      const theirs = reference(seed);
      for (let i = 0; i < 1_000; i++) {
        const value = ours();
        expect(value).toBe(theirs());
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });
});

describe("Monte Carlo simulation", () => {
  it("gives identical results for the same seed, and different markets for another seed", () => {
    const first = simulatePlan(defaults, 7);
    const second = simulatePlan(defaults, 7);
    expect(second.markets.growth).toEqual(first.markets.growth);
    expect(second.run.fundedMonths).toEqual(first.run.fundedMonths);
    expect(second.run.successRate).toBe(first.run.successRate);
    expect(second.bands).toEqual(first.bands);

    const other = simulatePlan(defaults, 8);
    expect(other.bands.real.p50).not.toEqual(first.bands.real.p50);
  });

  it("reproduces project() exactly at 0% volatility, in every scenario", () => {
    const plans: Assumptions[] = [
      { ...defaults, volatility: 0 },
      { ...defaults, volatility: 0, spend: 12_500 },
      { ...defaults, volatility: 0, spend: 20_000 },
      { portfolio: 2_500_000, spend: 10_500, rate: 7.5, volatility: 0, inflation: 2.8, years: 45 }
    ];
    for (const plan of plans) {
      for (const { key } of scenarios) {
        const expected = project(plan, key);
        const { run, bands } = simulatePlan(plan, 3, key, 50);
        expect(Array.from(run.fundedMonths)).toEqual(Array(50).fill(expected.fundedMonths));
        expect(run.successRate).toBe(expected.fullyFunded ? 1 : 0);
        expect(fundedMonthsPercentile(run, 0.1)).toBe(expected.fundedMonths);
        for (const basis of ["nominal", "real"] as const) {
          const balances = expected.rows.map(row => row.balance[basis]);
          expect(bands[basis].p10).toEqual(balances);
          expect(bands[basis].p50).toEqual(balances);
          expect(bands[basis].p90).toEqual(balances);
        }
      }
    }
  });

  it("never raises the success rate when spending goes up", () => {
    const cases: [Assumptions, ScenarioKey][] = [
      [defaults, "steady"],
      [{ ...defaults, volatility: 25, years: 40 }, "early_bear"],
      [{ ...defaults, rate: 5, volatility: 6, inflation: 4 }, "stagflation"]
    ];
    for (const [values, scenario] of cases) {
      const markets = simulateMarkets(drawNormals(11), values, scenario);
      const rates: number[] = [];
      for (let spend = 1_000; spend <= 35_000; spend += 250) {
        rates.push(runSimulation(markets, values.portfolio, spend).successRate);
      }
      rates.slice(1).forEach((rate, index) => expect(rate).toBeLessThanOrEqual(rates[index]));
      // The sweep runs from nearly always lasting to nearly never, so the check isn't vacuous.
      expect(rates[0]).toBeGreaterThan(0.95);
      expect(rates[rates.length - 1]).toBeLessThan(0.05);
      expect(new Set(rates).size).toBeGreaterThan(20);
    }
  });

  it("draws yearly returns whose geometric mean is the market return and whose standard deviation is the volatility", () => {
    const rate = 8;
    const volatility = 12;
    const paths = 40_000;
    const { growth } = simulateMarkets(drawNormals(5, paths, 1), { rate, volatility, inflation: 3, years: 1 });
    const yearly = Array.from(growth, monthly => monthly ** 12);
    const logMean = yearly.reduce((sum, gross) => sum + Math.log(gross), 0) / paths;
    const mean = yearly.reduce((sum, gross) => sum + gross, 0) / paths;
    const sd = Math.sqrt(yearly.reduce((sum, gross) => sum + (gross - mean) ** 2, 0) / (paths - 1));

    expect(Math.exp(logMean)).toBeCloseTo(1.08, 2);
    expect(sd).toBeCloseTo(0.12, 2);
    // The simple average sits above the compound one: about 8.7% here.
    const sigma = logVolatility(rate, volatility);
    expect(mean).toBeCloseTo(1.08 * Math.exp(sigma ** 2 / 2), 2);
    expect(1.08 * Math.exp(sigma ** 2 / 2)).toBeCloseTo(1.0866, 4);
  });

  it("solves the log volatility exactly from the yearly standard deviation", () => {
    expect(logVolatility(8, 0)).toBe(0);
    for (const [rate, volatility] of [[8, 12], [0, 25], [15, 5]]) {
      const sigma = logVolatility(rate, volatility);
      const median = 1 + rate / 100;
      const variance = median ** 2 * Math.exp(sigma ** 2) * (Math.exp(sigma ** 2) - 1);
      expect(Math.sqrt(variance)).toBeCloseTo(volatility / 100, 12);
    }
  });

  it("keeps a stress scenario's fixed years on every path and draws the rest", () => {
    const { growth, paths, years } = simulateMarkets(drawNormals(9, 200), defaults, "early_bear");
    const yearOne = new Set<number>();
    const yearTwo = new Set<number>();
    const yearThree = new Set<number>();
    for (let path = 0; path < paths; path++) {
      yearOne.add(growth[path * years]);
      yearTwo.add(growth[path * years + 1]);
      yearThree.add(growth[path * years + 2]);
    }
    expect([...yearOne]).toEqual([0.8 ** (1 / 12)]);
    expect([...yearTwo]).toEqual([0.9 ** (1 / 12)]);
    expect(yearThree.size).toBe(paths);
  });

  it("keeps each path's early years when the horizon changes", () => {
    const draws = drawNormals(4, 100);
    const short = simulateMarkets(draws, { ...defaults, years: 30 });
    const long = simulateMarkets(draws, { ...defaults, years: 80 });
    for (let path = 0; path < 100; path++) {
      expect(long.growth.subarray(path * 80, path * 80 + 30)).toEqual(short.growth.subarray(path * 30, path * 30 + 30));
    }
  });

  it("returns ordered, finite, nonnegative bands for every combination of slider endpoints", () => {
    for (let mask = 0; mask < 2 ** inputs.length; mask++) {
      const values = { ...defaults };
      inputs.forEach((input, bit) => { values[input.key] = mask & (1 << bit) ? input.max : input.min; });
      for (const { key } of scenarios) {
        const { run, bands } = simulatePlan(values, 2, key, 100);
        expect(run.successRate).toBeGreaterThanOrEqual(0);
        expect(run.successRate).toBeLessThanOrEqual(1);
        for (const basis of ["nominal", "real"] as const) {
          const { p10, p50, p90 } = bands[basis];
          expect(p10).toHaveLength(values.years + 1);
          p10.forEach((low, year) => {
            expect(Number.isFinite(p90[year])).toBe(true);
            expect(low).toBeGreaterThanOrEqual(0);
            expect(p50[year]).toBeGreaterThanOrEqual(low);
            expect(p90[year]).toBeGreaterThanOrEqual(p50[year]);
          });
        }
      }
    }
  });
});

describe("spend for a target success rate", () => {
  it("finds each path's highest sustainable spend: a hair under it lasts, a hair over runs out", () => {
    for (const [values, scenario] of SPEND_CASES) {
      const markets = simulateMarkets(drawNormals(6, 200), values, scenario);
      const spends = sustainableSpends(markets, values.portfolio);
      const plan = (spend: number) => ({ portfolio: values.portfolio, spend, years: values.years });
      for (let path = 0; path < markets.paths; path++) {
        const market = { growth: markets.growth, growthStart: path * markets.years, priceLevel: markets.priceLevel };
        const funded = (spend: number) => runWithdrawals(plan(spend), market).fundedMonths === values.years * 12;
        expect(funded(spends[path] * (1 - 1e-9))).toBe(true);
        expect(funded(spends[path] * (1 + 1e-9))).toBe(false);
      }
    }
  });

  it("gives the same success rate as running every path, at any spend", () => {
    for (const [values, scenario] of SPEND_CASES) {
      const markets = simulateMarkets(drawNormals(11), values, scenario);
      const sorted = sustainableSpends(markets, values.portfolio).sort();
      for (let spend = 500; spend <= 35_000; spend += 250) {
        expect(successAt(sorted, spend)).toBe(runSimulation(markets, values.portfolio, spend).successRate);
      }
    }
  });

  it("solves the highest whole-dollar spend that reaches each target success rate", () => {
    for (const [values, scenario] of SPEND_CASES) {
      const markets = simulateMarkets(drawNormals(12), values, scenario);
      const sorted = sustainableSpends(markets, values.portfolio).sort();
      for (const target of [0.5, 0.75, 0.9, 0.95, 1]) {
        const spend = spendForSuccess(sorted, target);
        expect(Number.isInteger(spend)).toBe(true);
        expect(runSimulation(markets, values.portfolio, spend).successRate).toBeGreaterThanOrEqual(target);
        expect(runSimulation(markets, values.portfolio, spend + 1).successRate).toBeLessThan(target);
      }
    }
  });

  it("matches the max sustainable spend at 0% volatility, in every scenario", () => {
    const plans: Assumptions[] = [
      { ...defaults, volatility: 0 },
      { portfolio: 2_500_000, spend: 10_500, rate: 7.5, volatility: 0, inflation: 2.8, years: 45 }
    ];
    for (const plan of plans) {
      for (const { key } of scenarios) {
        const markets = simulateMarkets(drawNormals(3, 20), plan, key);
        const sorted = sustainableSpends(markets, plan.portfolio).sort();
        // Every path is the same market, so they all share one limit.
        expect(sorted[0]).toBe(sorted[sorted.length - 1]);
        const { maxSustainableSpend } = calculateBenchmarks(plan, key);
        // Steady is solved in closed form; a stress scenario is searched to whole dollars.
        expect(spendForSuccess(sorted, 0.9)).toBe(Math.floor(maxSustainableSpend));
        if (key === "steady") expect(sorted[0]).toBeCloseTo(maxSustainableSpend, 6);
      }
    }
  });
});

describe("guardrails in the simulations", () => {
  it("reproduce project() with guardrails exactly at 0% volatility, in every scenario", () => {
    const guardrails = { maxCut: 25 };
    const plans: Assumptions[] = [
      { ...defaults, volatility: 0 },
      { ...defaults, volatility: 0, spend: 9_000 },
      { ...defaults, volatility: 0, spend: 16_000 }
    ];
    for (const plan of plans) {
      for (const { key } of scenarios) {
        const expected = project(plan, key, guardrails);
        const markets = simulateMarkets(drawNormals(3, 20), plan, key);
        const run = runSimulation(markets, plan.portfolio, plan.spend, { recordBalances: true, guardrails });
        expect(Array.from(run.fundedMonths)).toEqual(Array(20).fill(expected.fundedMonths));
        expect(balanceBands(run).real.p50).toEqual(expected.rows.map(row => row.balance.real));
      }
    }
  });

  it("give the same results for the same seed", () => {
    const guardrails = { maxCut: 30 };
    const markets = simulateMarkets(drawNormals(21), defaults);
    const first = runSimulation(markets, defaults.portfolio, defaults.spend, { recordBalances: true, guardrails });
    const second = runSimulation(simulateMarkets(drawNormals(21), defaults), defaults.portfolio, defaults.spend, { recordBalances: true, guardrails });
    expect(second.fundedMonths).toEqual(first.fundedMonths);
    expect(second.balances).toEqual(first.balances);
    expect(second.lowestSpend).toEqual(first.lowestSpend);
  });

  it("find the spend for a target success rate: it reaches the target and a dollar more doesn't", () => {
    for (const [values, scenario] of SPEND_CASES) {
      const markets = simulateMarkets(drawNormals(13), values, scenario);
      for (const maxCut of [10, 25, 50]) {
        const guardrails = { maxCut };
        for (const target of [0.5, 0.9]) {
          const spend = searchSpendForSuccess(markets, values.portfolio, target, guardrails);
          expect(Number.isInteger(spend)).toBe(true);
          expect(runSimulation(markets, values.portfolio, spend, { guardrails }).successRate).toBeGreaterThanOrEqual(target);
          expect(runSimulation(markets, values.portfolio, spend + 1, { guardrails }).successRate).toBeLessThan(target);
        }
      }
    }
  });

  it("search to the same answer as the per-path formula when spending is fixed", () => {
    for (const [values, scenario] of SPEND_CASES) {
      const markets = simulateMarkets(drawNormals(14), values, scenario);
      const sorted = sustainableSpends(markets, values.portfolio).sort();
      for (const target of [0.5, 0.75, 0.9, 1]) {
        expect(searchSpendForSuccess(markets, values.portfolio, target, null)).toBe(spendForSuccess(sorted, target));
      }
    }
  });

  it("never take spending below the floor, and count how often they cut it", () => {
    const markets = simulateMarkets(drawNormals(15), defaults);
    for (const maxCut of [5, 20, 50]) {
      const guardrails = { maxCut };
      const run = runSimulation(markets, defaults.portfolio, defaults.spend, { guardrails });
      const lowest = Array.from(run.lowestSpend ?? []);
      expect(lowest).toHaveLength(run.paths);
      lowest.forEach(share => {
        expect(share).toBeGreaterThanOrEqual(1 - maxCut / 100);
        expect(share).toBeLessThanOrEqual(1);
      });
      const cuts = spendingCuts(run, guardrails);
      expect(cuts.atFloor).toBeGreaterThan(0);
      expect(cuts.atFloor).toBeLessThanOrEqual(cuts.trimmed);
      expect(cuts.trimmed).toBeLessThan(1);
    }
    // Without guardrails nothing is recorded.
    expect(runSimulation(markets, defaults.portfolio, defaults.spend).lowestSpend).toBeNull();
  });

  it("let the defaults spend more at 90% success than fixed spending", () => {
    const markets = simulateMarkets(drawNormals(1), defaults);
    const fixed = spendForSuccess(sustainableSpends(markets, defaults.portfolio).sort(), 0.9);
    const flexible = searchSpendForSuccess(markets, defaults.portfolio, 0.9, { maxCut: 20 });
    expect(fixed).toBe(7_670);
    expect(flexible).toBe(8_945);
  });
});
