import { describe, expect, it } from "vitest";
import { clampFee, describeExtras, noExtras, returnAfterFee, sameExtras, type Extras } from "./extras";
import {
  buildUrlSearch,
  calculateBenchmarks,
  defaults,
  hasUrlState,
  parseUrlState,
  project,
  type Assumptions,
  type ScenarioKey
} from "./projection";
import { drawNormals, runSimulation, searchSpendForSuccess, simulateMarkets, spendForSuccess, sustainableSpends } from "./simulation";
import { defaultSettings, readSettings, samePlan } from "./storage";

const PLANS: [Assumptions, ScenarioKey][] = [
  [defaults, "steady"],
  [{ ...defaults, volatility: 25, years: 40 }, "early_bear"],
  [{ ...defaults, rate: 5, volatility: 6, inflation: 4 }, "stagflation"],
  [{ portfolio: 800_000, spend: 3_000, rate: 6.5, volatility: 15, inflation: 2.5, years: 80 }, "lost_decade"]
];

const roundTrip = (extras: Extras) => parseUrlState(buildUrlSearch(defaults, "real", "steady", 1, null, extras)).extras;

describe("a plan without extras", () => {
  it("gives exactly the results it did before they existed", () => {
    // Recorded from the version before extras: funded months, ending balance, the two spend limits,
    // success rate and 90% spend, with fixed spending and then with guardrails.
    const recorded = [
      [720, 3256837.9216492972, 12809.09892529669, 12063.80645625643, 0.526, 7670],
      [720, 3256837.9216492972, 13723, 12063, 0.652, 8945],
      [256, 0, 8932, 6759, 0.239, 3422],
      [382, 0, 11004, 8327, 0.349, 4251],
      [226, 0, 4473, 1297, 0, 3314],
      [279, 0, 5488, 1432, 0, 4089],
      [333, 0, 2037, 1906, 0.123, 1065],
      [483, 0, 2454, 2286, 0.216, 1283]
    ];
    const results = PLANS.flatMap(([values, scenario]) => [null, { maxCut: 20 }].map(guardrails => {
      const { portfolio, spend, years } = values;
      const markets = simulateMarkets(drawNormals(1), values, scenario, noExtras);
      const projection = project(values, scenario, guardrails, noExtras);
      const limits = calculateBenchmarks(values, scenario, guardrails, noExtras);
      return [
        projection.fundedMonths,
        projection.rows[years].balance.real,
        limits.maxSustainableSpend,
        limits.capitalPreservingSpend,
        runSimulation(markets, portfolio, spend, { guardrails }).successRate,
        guardrails
          ? searchSpendForSuccess(markets, portfolio, 0.9, guardrails)
          : spendForSuccess(sustainableSpends(markets, portfolio).sort(), 0.9)
      ];
    }));
    expect(results).toEqual(recorded);
  });

  it("adds nothing to its link, and opens from links and saved plans that never mention extras", () => {
    expect(buildUrlSearch(defaults, "real", "steady", 1, null, noExtras)).toBe(buildUrlSearch(defaults, "real", "steady", 1));
    expect(parseUrlState("?p=1000000").extras).toEqual(noExtras);
    const { extras, ...older } = defaultSettings;
    expect(extras).toEqual(noExtras);
    expect(readSettings(older)).toEqual(defaultSettings);
    expect(describeExtras(noExtras)).toEqual([]);
  });
});

describe("annual fee", () => {
  const withFee = (fee: number): Extras => ({ ...noExtras, fee });

  it("works like a lower return, in the projection and its limits", () => {
    const fee = 0.75;
    const lower = { ...defaults, rate: returnAfterFee(defaults.rate, fee) };
    expect(lower.rate).toBeCloseTo(7.19, 10);
    const charged = project(defaults, "steady", null, withFee(fee));
    const plain = project(lower);
    expect(charged.fundedMonths).toBe(plain.fundedMonths);
    charged.rows.forEach((row, year) => expect(row.balance.nominal).toBeCloseTo(plain.rows[year].balance.nominal, 2));
    const limits = calculateBenchmarks(defaults, "steady", null, withFee(fee));
    expect(limits.realReturnRate).toBeCloseTo(calculateBenchmarks(lower).realReturnRate, 10);
    const best = Math.floor(limits.maxSustainableSpend);
    expect(project({ ...defaults, spend: best }, "steady", null, withFee(fee)).fullyFunded).toBe(true);
    expect(project({ ...defaults, spend: best + 1 }, "steady", null, withFee(fee)).fullyFunded).toBe(false);
  });

  it("also comes out of a stress scenario's fixed years", () => {
    const row = project({ ...defaults, inflation: 0 }, "early_bear", null, withFee(1)).rows[1];
    // $3M losing 20% then a 1% fee, less a year of withdrawals that shrank along with it.
    expect(row.balance.nominal).toBeLessThan(3_000_000 * 0.8 * 0.99 - 12 * 12_000 * 0.8);
    expect(row.balance.nominal).toBeGreaterThan(3_000_000 * 0.8 * 0.99 - 12 * 12_000);
  });

  it("matches the projection in the simulations at 0% volatility, and lowers the odds otherwise", () => {
    const steady = { ...defaults, volatility: 0 };
    const run = runSimulation(simulateMarkets(drawNormals(2, 5), steady, "early_bear", withFee(1)), 3_000_000, 12_000, { recordBalances: true });
    const projection = project(steady, "early_bear", null, withFee(1));
    expect(run.fundedMonths[0]).toBe(projection.fundedMonths);
    expect(run.balances?.[1]).toBe(projection.rows[1].balance.nominal);
    const odds = [0, 0.5, 1, 3].map(fee => runSimulation(simulateMarkets(drawNormals(1), defaults, "steady", withFee(fee)), 3_000_000, 12_000).successRate);
    odds.slice(1).forEach((rate, index) => expect(rate).toBeLessThan(odds[index]));
  });

  it("keeps hundredths of a percent and stays on its slider", () => {
    expect(clampFee(0.034)).toBe(0.03);
    expect(clampFee(9)).toBe(3);
    expect(clampFee(-1)).toBe(0);
    expect(clampFee(Number.NaN)).toBe(0);
  });

  it("travels in links and saved plans, and makes a plan a different one", () => {
    expect(roundTrip(withFee(0.03))).toEqual(withFee(0.03));
    expect(parseUrlState("?fee=abc").extras).toEqual(noExtras);
    expect(hasUrlState("?fee=1")).toBe(true);
    const settings = { ...defaultSettings, extras: withFee(0.5) };
    expect(readSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    expect(samePlan(settings, defaultSettings)).toBe(false);
    expect(sameExtras(withFee(0.5), withFee(0.5))).toBe(true);
  });
});
