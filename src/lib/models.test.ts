import { describe, expect, it } from "vitest";
import { buildCashFlow } from "./cashflow";
import { noExtras, type Extras, type MonthlyFlow } from "./extras";
import { HISTORY_END, INFLATION_GAPS, surprisesAt, YEARS } from "./history";
import { MIXES } from "./mix";
import { INFLATION_DRIFT, MODELS } from "./models";
import { defaults, priceLevels, runWithdrawals } from "./projection";
import {
  balanceBand,
  drawNormals,
  marketPath,
  runSimulation,
  searchSpendForSuccess,
  simulateMarkets,
  spendForSuccess,
  successAt,
  sustainableSpends,
  type SimulatedMarkets
} from "./simulation";

const draws = drawNormals(1, 1_000);
const values = { ...defaults, portfolio: 1_000_000, spend: 3_500, years: 30 };
const flow = (monthly: number, rises: boolean, from = 1, to: number | null = null): MonthlyFlow => ({ name: "", monthly, from, to, rises });
const simulate = (model: "varying" | "history" | "steady", extras: Extras = noExtras, scenario: "steady" | "early_bear" | "stagflation" = "steady", from = values) =>
  simulateMarkets(draws, from, scenario, extras, from.years, model);
const drifts = ({ drift }: SimulatedMarkets) => {
  if (!drift) throw new Error("Inflation doesn't vary.");
  return drift;
};
const mean = (all: readonly number[]) => all.reduce((sum, value) => sum + value, 0) / all.length;
const deviation = (all: readonly number[]) => Math.sqrt(mean(all.map(value => (value - mean(all)) ** 2)));
/** Every path's inflation gap in a year (from 1), in logs. */
const gapsIn = (markets: SimulatedMarkets, year: number) =>
  Array.from({ length: markets.paths }, (_, path) => {
    const at = path * (markets.years + 1) + year;
    return Math.log(drifts(markets)[at] / drifts(markets)[at - 1]);
  });

describe("the history", () => {
  it("covers 1928 to 2025, and gives the mixes the returns they're listed with", () => {
    expect(YEARS).toHaveLength(98);
    expect(HISTORY_END).toBe(2025);
    for (const { stocks, rate, volatility } of MIXES) {
      const returns = YEARS.map(([equity, bonds]) => (equity * stocks + bonds * (100 - stocks)) / 100);
      const compound = (Math.exp(mean(returns.map(value => Math.log(1 + value / 100)))) - 1) * 100;
      expect(compound).toBeCloseTo(rate, 0);
      expect(Math.abs(compound - rate)).toBeLessThan(0.06);
      expect(Math.abs(deviation(returns) * Math.sqrt(98 / 97) - volatility)).toBeLessThan(0.06);
    }
  });

  it("is measured from its own average, so a plan keeps its return, volatility and inflation", () => {
    for (const volatility of [0, 7.5, 12, 25]) {
      const surprises = Array.from(surprisesAt(volatility));
      expect(mean(surprises)).toBeCloseTo(0, 10);
      expect(deviation(surprises)).toBeCloseTo(1, 10);
    }
    expect(mean(Array.from(INFLATION_GAPS))).toBeCloseTo(0, 10);
  });

  it("matches what inflation has done since 1947", () => {
    const recent = YEARS.slice(1947 - 1928).map(([, , inflation]) => Math.log(1 + inflation / 100));
    const gaps = recent.map(value => value - mean(recent));
    const carried = gaps.slice(1).reduce((sum, gap, index) => sum + gap * gaps[index], 0) / gaps.reduce((sum, gap) => sum + gap * gap, 0);
    expect(deviation(gaps)).toBeCloseTo(INFLATION_DRIFT.spread, 2);
    expect(Math.abs(carried - INFLATION_DRIFT.carry)).toBeLessThan(0.05);
  });
});

describe("inflation that varies", () => {
  it("strays as far as it should, and carries over", () => {
    const markets = simulate("varying");
    expect(gapsIn(markets, 1).every(gap => gap !== 0)).toBe(true);
    const [before, after] = [gapsIn(markets, 20), gapsIn(markets, 21)];
    expect(Math.abs(deviation(after) - INFLATION_DRIFT.spread)).toBeLessThan(0.002);
    const carried = mean(before.map((gap, path) => gap * after[path])) / mean(before.map(gap => gap * gap));
    expect(Math.abs(carried - INFLATION_DRIFT.carry)).toBeLessThan(0.08);
    // As many paths end with higher prices than planned as with lower ones.
    const higher = Array.from({ length: 1_000 }, (_, path) => drifts(markets)[path * 31 + 30]).filter(ratio => ratio > 1).length;
    expect(Math.abs(higher - 500)).toBeLessThan(60);
  });

  it("leaves the returns alone", () => {
    expect(simulate("varying").growth).toEqual(simulate("steady").growth);
    expect(simulate("steady").drift).toBeNull();
  });

  it("makes money less likely to last", () => {
    const odds = (model: "varying" | "steady") => runSimulation(simulate(model), values.portfolio, values.spend).successRate;
    expect(odds("varying")).toBeLessThan(odds("steady"));
  });
});

describe("real history", () => {
  it("goes on year by year until it jumps, about once in ten years", () => {
    const { history, yearsPerPath } = draws;
    let jumps = 0;
    let steps = 0;
    history.forEach((year, index) => {
      expect(year).toBeLessThan(YEARS.length);
      if (index % yearsPerPath === 0) return;
      steps++;
      if (year !== (history[index - 1] + 1) % YEARS.length) jumps++;
    });
    expect(jumps / steps).toBeCloseTo(0.1, 2);
    expect(new Set(history).size).toBe(YEARS.length);
  });

  it("takes a year's return and inflation together", () => {
    const markets = simulate("history");
    const gaps = gapsIn(markets, 5);
    gaps.slice(0, 50).forEach((gap, path) => {
      expect(gap).toBeCloseTo(INFLATION_GAPS[draws.history[path * draws.yearsPerPath + 4]], 10);
    });
  });
});

describe("every market model", () => {
  const plans: Extras[] = [
    noExtras,
    { ...noExtras, incomes: [flow(1_000, true, 8), flow(700, false)], bills: [flow(900, false, 1, 12), flow(300, true)], costs: [{ name: "", amount: 40_000, year: 6 }] }
  ];

  it("replays the same markets from the same seed, whatever the horizon", () => {
    for (const { key } of MODELS) {
      const [short, long] = [30, 80].map(years => simulateMarkets(draws, { ...values, years }, "steady", noExtras, years, key));
      const again = simulateMarkets(drawNormals(1, 1_000), values, "steady", noExtras, 30, key);
      expect(again.growth).toEqual(short.growth);
      expect(again.drift).toEqual(short.drift);
      for (const path of [0, 7, 999]) {
        expect(Array.from(long.growth.slice(path * 80, path * 80 + 30))).toEqual(Array.from(short.growth.slice(path * 30, path * 30 + 30)));
        if (short.drift) expect(Array.from(drifts(long).slice(path * 81, path * 81 + 31))).toEqual(Array.from(short.drift.slice(path * 31, path * 31 + 31)));
      }
    }
  });

  it("keeps a stress scenario's fixed years, inflation included", () => {
    for (const model of ["varying", "history"] as const) {
      expect(gapsIn(simulate(model, noExtras, "stagflation"), 3).every(gap => gap === 0)).toBe(true);
      expect(gapsIn(simulate(model, noExtras, "stagflation"), 4).some(gap => gap !== 0)).toBe(true);
      expect(simulate(model, noExtras, "early_bear").growth[0]).toBeCloseTo(0.8 ** (1 / 12), 12);
    }
  });

  it("gives the same odds from the per-path formula as from running every path", () => {
    for (const { key } of MODELS) {
      for (const extras of plans) {
        const markets = simulate(key, extras, "early_bear");
        const sorted = sustainableSpends(markets, values.portfolio).sort();
        for (const spend of [2_000, 3_000, 4_000]) {
          expect(successAt(sorted, spend)).toBe(runSimulation(markets, values.portfolio, spend).successRate);
        }
        expect(searchSpendForSuccess(markets, values.portfolio, 0.9, null)).toBe(spendForSuccess(sorted, 0.9));
      }
    }
  });

  it("moves what rises with inflation to each path's own prices, and nothing else", () => {
    // The same path with its prices written out as the planned ones has to come to the same balances.
    const extras = plans[1];
    const markets = simulate("varying", extras);
    for (const path of [0, 1, 2, 3]) {
      const balances = new Float64Array(31);
      runWithdrawals({ portfolio: 3_000_000, spend: 3_500, years: 30 }, marketPath(markets, path), { balances });
      let balance = 3_000_000;
      for (let year = 1; year <= 30; year++) {
        const price = 1.03 ** (year - 1) * drifts(markets)[path * 31 + year - 1];
        for (let month = 1; month <= 12; month++) {
          balance *= markets.growth[path * 30 + year - 1];
          const income = (year >= 8 ? 1_000 * price : 0) + 700;
          const bills = (year <= 12 ? 900 : 0) + 300 * price;
          balance -= 3_500 * price + bills - income + (year === 6 && month === 1 ? 40_000 * price : 0);
        }
        expect(balances[year]).toBeCloseTo(balance, 2);
      }
    }
  });

  it("lets guardrails expect the planned inflation from wherever prices are by then", () => {
    const extras: Extras = { ...plans[1], tax: 15, change: { percent: -20, from: 16 } };
    const planned = priceLevels(3, 30, "steady");
    const flowAt = (prices: Float64Array) => {
      const built = buildCashFlow(extras, 8, prices, 30);
      if (!built) throw new Error("This plan has income.");
      return built;
    };
    const [usual, higher] = [flowAt(planned), flowAt(planned.map(price => price * 1.25))];
    for (let year = 0; year < 30; year++) {
      for (const key of ["income", "bill", "ahead"] as const) {
        expect(usual[key][year] + 0.25 * usual.rising[key][year]).toBeCloseTo(higher[key][year], 4);
      }
      expect(usual.shareAhead[year]).toBeCloseTo(higher.shareAhead[year], 10);
    }
  });

  it("shows balances in today's dollars at each path's own prices", () => {
    const markets = simulate("varying");
    const run = runSimulation(markets, 3_000_000, 3_500, { recordBalances: true });
    const [nominal, real] = [balanceBand(run, "nominal"), balanceBand(run, "real")];
    const own = Array.from({ length: 1_000 }, (_, path) => {
      const at = path * 31 + 30;
      return (run.balances?.[at] ?? 0) / (markets.priceLevel[360] * drifts(markets)[at]);
    }).sort((a, b) => a - b);
    expect(real.p50[30]).toBeCloseTo((own[499] + own[500]) / 2, 4);
    expect(real.p50[0]).toBe(nominal.p50[0]);
  });
});
