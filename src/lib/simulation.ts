import {
  inputs,
  priceLevels,
  runWithdrawals,
  scenarioReturn,
  type Assumptions,
  type Basis,
  type ScenarioKey
} from "./projection";

/** How many market paths each simulation runs. */
export const SIMULATION_PATHS = 1_000;

/** The seed used until someone draws new markets. Links carry the seed, so they replay the same paths. */
export const DEFAULT_SEED = 1;

/**
 * Every path draws a return for the longest horizon the inputs allow. A path's year-5 return then stays
 * the same when the horizon changes, so dragging the horizon slider doesn't reshuffle the markets.
 */
const MAX_YEARS = inputs.find(input => input.key === "years")?.max ?? 80;

/** mulberry32: a small, fast 32-bit generator. The same seed always gives the same sequence in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A fresh random seed for a new set of simulated markets. */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** Standard normal draws for every path and year. They depend only on the seed, so they're drawn once and reused. */
export interface NormalDraws {
  paths: number;
  yearsPerPath: number;
  /** Path p, year y (from 1) sits at `z[p × yearsPerPath + y − 1]`. */
  z: Float64Array;
}

export function drawNormals(seed: number, paths: number = SIMULATION_PATHS, yearsPerPath: number = MAX_YEARS): NormalDraws {
  const random = mulberry32(seed);
  const z = new Float64Array(paths * yearsPerPath);
  for (let i = 0; i < z.length; i += 2) {
    // Box–Muller: two uniforms give two independent standard normals. 1 − u keeps the log away from 0.
    const radius = Math.sqrt(-2 * Math.log(1 - random()));
    const angle = 2 * Math.PI * random();
    z[i] = radius * Math.cos(angle);
    if (i + 1 < z.length) z[i + 1] = radius * Math.sin(angle);
  }
  return { paths, yearsPerPath, z };
}

/**
 * The standard deviation σ of log returns that gives yearly returns the requested standard deviation v,
 * when the median yearly growth is 1 + r (r is the geometric, compound average):
 * Var(1 + R) = (1 + r)² · e^σ² · (e^σ² − 1), so e^σ² = (1 + √(1 + 4v² / (1 + r)²)) / 2.
 * Both rates are in percent. Zero volatility gives exactly zero.
 */
export function logVolatility(rate: number, volatility: number): number {
  const ratio = volatility / 100 / (1 + rate / 100);
  return Math.sqrt(Math.log((1 + Math.sqrt(1 + 4 * ratio * ratio)) / 2));
}

/** Monthly growth factors for every simulated path, plus the price path they all share. */
export interface SimulatedMarkets {
  paths: number;
  years: number;
  /** Path p, year y (from 1) sits at `growth[p × years + y − 1]`. */
  growth: Float64Array;
  priceLevel: Float64Array;
}

/**
 * Turns the normal draws into lognormal yearly returns: ln(1 + R) ~ Normal(ln(1 + r), σ²). Inflation stays
 * at the input. A stress scenario keeps its fixed years; only the other years are drawn at random.
 */
export function simulateMarkets(
  draws: NormalDraws,
  { rate, volatility, inflation, years }: Pick<Assumptions, "rate" | "volatility" | "inflation" | "years">,
  scenario: ScenarioKey = "steady"
): SimulatedMarkets {
  const { paths, yearsPerPath, z } = draws;
  if (years > yearsPerPath) throw new RangeError(`The draws cover ${yearsPerPath} years, not ${years}.`);
  const median = 1 + rate / 100;
  const sigma = logVolatility(rate, volatility);
  const growth = new Float64Array(paths * years);

  for (let year = 1; year <= years; year++) {
    const fixed = scenarioReturn(scenario, year);
    // Same expression as the steady projection, so zero volatility reproduces it exactly.
    const fixedGrowth = fixed === null ? 0 : (1 + fixed / 100) ** (1 / 12);
    for (let path = 0; path < paths; path++) {
      growth[path * years + year - 1] = fixed === null
        ? (median * Math.exp(sigma * z[path * yearsPerPath + year - 1])) ** (1 / 12)
        : fixedGrowth;
    }
  }

  return { paths, years, growth, priceLevel: priceLevels(inflation, years, scenario) };
}

export interface SimulationRun {
  paths: number;
  years: number;
  /** Share of paths that fund every month of the horizon, from 0 to 1. */
  successRate: number;
  /** Fully funded months on each path. */
  fundedMonths: Int32Array;
  /** Each path's nominal balance by year (path p, year y at `p × (years + 1) + y`), when recorded. */
  balances: Float64Array | null;
  priceLevel: Float64Array;
}

/** Runs one spending plan through every simulated path, using the same monthly loop as `project()`. */
export function runSimulation(
  markets: SimulatedMarkets,
  portfolio: number,
  spend: number,
  { recordBalances = false } = {}
): SimulationRun {
  const { paths, years, growth, priceLevel } = markets;
  const plan = { portfolio, spend, years };
  const fundedMonths = new Int32Array(paths);
  const balances = recordBalances ? new Float64Array(paths * (years + 1)) : null;
  let successes = 0;

  for (let path = 0; path < paths; path++) {
    const outcome = runWithdrawals(
      plan,
      { growth, growthStart: path * years, priceLevel },
      balances ? { balances, balancesStart: path * (years + 1) } : undefined
    );
    fundedMonths[path] = outcome.fundedMonths;
    if (outcome.fundedMonths === years * 12) successes++;
  }

  return { paths, years, successRate: successes / paths, fundedMonths, balances, priceLevel };
}

/** Linear interpolation between the closest ranks of an ascending array. */
function percentile(sorted: ArrayLike<number>, p: number): number {
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.min(sorted.length - 1, lower + 1);
  return sorted[lower] + (position - lower) * (sorted[upper] - sorted[lower]);
}

/** The 10th, 50th and 90th percentile balance across paths, for each year from the start. */
export interface BalanceBand {
  p10: number[];
  p50: number[];
  p90: number[];
}

/**
 * Percentile balances for every year in both bases. Every path shares one price path, so today's-dollar
 * percentiles are the future-dollar ones divided by that year's price level.
 */
export function balanceBands(run: SimulationRun): Record<Basis, BalanceBand> {
  const { paths, years, balances, priceLevel } = run;
  if (!balances) throw new Error("balanceBands needs a run made with recordBalances.");
  const nominal: BalanceBand = { p10: [], p50: [], p90: [] };
  const real: BalanceBand = { p10: [], p50: [], p90: [] };
  const column = new Float64Array(paths);

  for (let year = 0; year <= years; year++) {
    for (let path = 0; path < paths; path++) column[path] = balances[path * (years + 1) + year];
    column.sort();
    const price = priceLevel[year * 12];
    for (const [key, p] of [["p10", 0.1], ["p50", 0.5], ["p90", 0.9]] as const) {
      const value = percentile(column, p);
      nominal[key].push(value);
      real[key].push(value / price);
    }
  }

  return { nominal, real };
}

/**
 * How long the money lasts on the path at percentile p (in months, capped at the horizon), so `p = 0.1`
 * reads as "1 in 10 simulations runs out within this long".
 */
export function fundedMonthsPercentile(run: SimulationRun, p: number): number {
  const sorted = Int32Array.from(run.fundedMonths).sort();
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
