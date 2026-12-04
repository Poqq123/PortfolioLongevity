import { describe, expect, it } from "vitest";
import { defaults, inputs, project, scenarios, type Assumptions, type ScenarioKey } from "./projection";
import {
  balanceBands,
  drawNormals,
  fundedMonthsPercentile,
  logVolatility,
  mulberry32,
  runSimulation,
  simulateMarkets,
  SIMULATION_PATHS
} from "./simulation";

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
