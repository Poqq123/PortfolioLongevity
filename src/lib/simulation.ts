import { buildCashFlow, type CashFlow } from "./cashflow";
import { feeKeeps, noExtras, type Extras } from "./extras";
import {
  highestSpend,
  inputs,
  priceLevels,
  runWithdrawals,
  scenarioReturn,
  type Assumptions,
  type Basis,
  type Guardrails,
  type ScenarioKey
} from "./projection";

/** How many market paths each simulation runs. */
export const SIMULATION_PATHS = 1_000;

/** The success rate the odds-based spend shortcut aims for. */
export const SUCCESS_TARGET = 0.9;

/** The seed used until someone draws new markets. Links carry the seed, so they replay the same paths. */
export const DEFAULT_SEED = 1;

/**
 * Every path draws a return for the longest horizon the inputs allow. A path's year-5 return then stays
 * the same when the horizon changes, so dragging the horizon slider doesn't reshuffle the markets.
 */
export const MAX_YEARS = inputs.find(input => input.key === "years")?.max ?? 80;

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

/** Monthly growth factors for every simulated path, plus the price path and the income and costs they all share. */
export interface SimulatedMarkets {
  paths: number;
  years: number;
  /** The plan's last year. The markets can run past it, to see how long the money really lasts. */
  horizon: number;
  /** Path p, year y (from 1) sits at `growth[p × years + y − 1]`. */
  growth: Float64Array;
  priceLevel: Float64Array;
  flow: CashFlow | null;
}

/**
 * Turns the normal draws into lognormal yearly returns: ln(1 + R) ~ Normal(ln(1 + r), σ²). Inflation stays
 * at the input. A stress scenario keeps its fixed years; only the other years are drawn at random. Fees come
 * out of every year. With a `horizon` before the last of the `years`, a plan's own years go exactly as they do
 * without the ones after it.
 */
export function simulateMarkets(
  draws: NormalDraws,
  { rate, volatility, inflation, years }: Pick<Assumptions, "rate" | "volatility" | "inflation" | "years">,
  scenario: ScenarioKey = "steady",
  extras: Extras = noExtras,
  horizon: number = years
): SimulatedMarkets {
  const { paths, yearsPerPath, z } = draws;
  if (years > yearsPerPath) throw new RangeError(`The draws cover ${yearsPerPath} years, not ${years}.`);
  const median = 1 + rate / 100;
  const sigma = logVolatility(rate, volatility);
  const keeps = feeKeeps(extras.fee);
  const growth = new Float64Array(paths * years);

  for (let year = 1; year <= years; year++) {
    const fixed = scenarioReturn(scenario, year);
    // Same expression as the steady projection, so zero volatility reproduces it exactly.
    const fixedGrowth = fixed === null ? 0 : ((1 + fixed / 100) * keeps) ** (1 / 12);
    for (let path = 0; path < paths; path++) {
      growth[path * years + year - 1] = fixed === null
        ? (median * Math.exp(sigma * z[path * yearsPerPath + year - 1]) * keeps) ** (1 / 12)
        : fixedGrowth;
    }
  }

  const priceLevel = priceLevels(inflation, years, scenario);
  return { paths, years, horizon, growth, priceLevel, flow: buildCashFlow(extras, rate, priceLevel, years, horizon) };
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
  /** With guardrails, how low each path's spending went before its money ran out, as a share of the starting spend. */
  lowestSpend: Float64Array | null;
}

/** Whether the money lasts the whole horizon on one path. */
export function pathLasts(
  { years, growth, priceLevel, flow }: SimulatedMarkets,
  path: number,
  portfolio: number,
  spend: number,
  guardrails: Guardrails | null
): boolean {
  const market = { growth, growthStart: path * years, priceLevel, flow };
  return runWithdrawals({ portfolio, spend, years, guardrails }, market).fundedMonths === years * 12;
}

/** Runs one spending plan through every simulated path, using the same monthly loop as `project()`. */
export function runSimulation(
  markets: SimulatedMarkets,
  portfolio: number,
  spend: number,
  { recordBalances = false, guardrails = null }: { recordBalances?: boolean; guardrails?: Guardrails | null } = {}
): SimulationRun {
  const { paths, years, horizon, growth, priceLevel, flow } = markets;
  const plan = { portfolio, spend, years, horizon, guardrails };
  const fundedMonths = new Int32Array(paths);
  const balances = recordBalances ? new Float64Array(paths * (years + 1)) : null;
  const lowestSpend = guardrails ? new Float64Array(paths) : null;
  let successes = 0;

  for (let path = 0; path < paths; path++) {
    const outcome = runWithdrawals(
      plan,
      { growth, growthStart: path * years, priceLevel, flow },
      balances ? { balances, balancesStart: path * (years + 1) } : undefined
    );
    fundedMonths[path] = outcome.fundedMonths;
    if (lowestSpend) lowestSpend[path] = outcome.lowestSpend;
    if (outcome.fundedMonths === years * 12) successes++;
  }

  return { paths, years, successRate: successes / paths, fundedMonths, balances, priceLevel, lowestSpend };
}

/** How many paths have to last for a success rate of at least `target` (0 to 1). */
function pathsNeeded(paths: number, target: number): number {
  // The small allowance stops float noise in target × paths, such as 0.9 × 1,000 coming out a hair over 900,
  // from asking for one path too many.
  return Math.min(paths, Math.max(1, Math.ceil(target * paths - 1e-9)));
}

/** Whether at least `target` (0 to 1) of the paths last, running no more of them than it takes to be sure. */
export function reachesTarget(paths: number, target: number, lasts: (path: number) => boolean): boolean {
  const needed = pathsNeeded(paths, target);
  let funded = 0;
  for (let path = 0; path < paths; path++) {
    if (lasts(path)) {
      if (++funded >= needed) return true;
    } else if (path + 1 - funded > paths - needed) {
      return false;
    }
  }
  return false;
}

/**
 * The highest whole number up to `ceiling` at which at least `target` of the paths last, or 0 when none does.
 * A higher number has to make it harder for a path to last. The answer always reaches the target and one more
 * doesn't, checked against full runs, so the rare path that breaks that rule can't make it wrong.
 */
function highestLasting(paths: number, target: number, lasts: (path: number, amount: number) => boolean, ceiling: number): number {
  const needed = pathsNeeded(paths, target);
  // Bisection that only reruns the paths still in doubt. A path that lasts at some number should last at
  // any lower one, so a path that lasts at the top of the range lasts across all of it (`sure`), and one
  // that runs out at the bottom runs out across all of it (dropped).
  let low = 0; // taken to reach the target, and `high` not to: both are checked below
  let high = ceiling;
  let sure = 0;
  let open = Array.from({ length: paths }, (_, path) => path);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    const lastsAtMid: number[] = [];
    const runsOutAtMid: number[] = [];
    let next = 0;
    // Stop once the answer at `mid` is certain; the paths not run yet stay in doubt.
    while (
      next < open.length &&
      sure + lastsAtMid.length < needed &&
      sure + lastsAtMid.length + open.length - next >= needed
    ) {
      const path = open[next++];
      (lasts(path, mid) ? lastsAtMid : runsOutAtMid).push(path);
    }
    const notRun = open.slice(next);
    if (sure + lastsAtMid.length >= needed) {
      low = mid;
      open = lastsAtMid.concat(notRun);
    } else {
      high = mid;
      sure += lastsAtMid.length;
      open = runsOutAtMid.concat(notRun);
    }
  }

  // Check the answer with every path, and fall back to a plain search over full runs if it's wrong.
  const reaches = (amount: number) => reachesTarget(paths, target, path => lasts(path, amount));
  if (reaches(low) && !reaches(low + 1)) return low;
  return highestSpend(reaches, ceiling);
}

/**
 * The highest whole-dollar monthly spend whose success rate is at least `target` (0 to 1), searched by
 * running the paths. Guardrails make each path's spending depend on its own balance, so the per-path
 * formula behind `spendForSuccess` doesn't apply. It's 0 when costs alone sink the plan. With a spend
 * that's known to miss the target, the search stays under it.
 */
export function searchSpendForSuccess(
  markets: SimulatedMarkets,
  portfolio: number,
  target: number,
  guardrails: Guardrails | null,
  tooMuch: number = Infinity
): number {
  // Spending the whole portfolio in a month, on top of any income, runs out in the second.
  const ceiling = Math.min(tooMuch, Math.ceil(portfolio + (markets.flow ? markets.flow.income[0] : 0)));
  return highestLasting(markets.paths, target, (path, spend) => pathLasts(markets, path, portfolio, spend, guardrails), ceiling);
}

/**
 * The smallest portfolio whose success rate is at least `target` (0 to 1): a whole number of `step` dollars, more
 * than `above` and no more than `most`. Null when even that much isn't enough.
 */
export function searchPortfolioForSuccess(
  markets: SimulatedMarkets,
  spend: number,
  target: number,
  guardrails: Guardrails | null,
  { above, most, step }: { above: number; most: number; step: number }
): number | null {
  const least = (Math.floor(above / step) + 1) * step;
  if (least > most) return null;
  // Counted down from the most, so that a higher number makes it harder to last.
  const lasts = (path: number, stepsLess: number) => pathLasts(markets, path, most - stepsLess * step, spend, guardrails);
  if (!reachesTarget(markets.paths, target, path => lasts(path, 0))) return null;
  return most - highestLasting(markets.paths, target, lasts, (most - least) / step) * step;
}

/** With guardrails, the share of paths whose spending was ever trimmed, and the share cut all the way to the floor. */
export function spendingCuts(run: SimulationRun, guardrails: Guardrails): { trimmed: number; atFloor: number } {
  if (!run.lowestSpend) throw new Error("spendingCuts needs a run made with guardrails.");
  const floor = 1 - guardrails.maxCut / 100;
  let trimmed = 0;
  let atFloor = 0;
  for (const lowest of run.lowestSpend) {
    if (lowest < 1 - 1e-9) trimmed++;
    if (lowest <= floor + 1e-9) atFloor++;
  }
  return { trimmed: trimmed / run.paths, atFloor: atFloor / run.paths };
}

/**
 * Whether `sustainableSpends` covers these markets. It needs every withdrawal to grow in step with the spend,
 * and with both income and tax it doesn't: income is taxed at once when it's invested, but tax on a withdrawal
 * depends on how much of the spending income already pays for.
 */
export function hasPathFormula({ flow }: SimulatedMarkets): boolean {
  return !flow || flow.keeps === 1 || flow.income.every(amount => amount === 0);
}

/**
 * The highest monthly spend each path can fund for the whole horizon, one per path in path order.
 * Every withdrawal grows in step with the spend, so a path lasts exactly when the spend is at most the
 * portfolio divided by the present value of spending $1 a month: each month's inflation-raised withdrawal,
 * discounted by what the path has earned by then. Measured that way the balance only ever falls, so the
 * last month decides: up to float rounding, `runSimulation` funds a path just when the spend is at most this.
 *
 * Income adds its own present value to the portfolio and costs take theirs away, so the balance can
 * rise again. Then every month has to be covered by what has arrived so far: the limit is the lowest of the
 * ones each month sets, and it's below zero when the costs alone run the money out.
 */
export function sustainableSpends(markets: SimulatedMarkets, portfolio: number): Float64Array {
  if (!hasPathFormula(markets)) throw new Error("With both income and tax, search for the spend instead.");
  const { paths, years, growth, priceLevel, flow } = markets;
  const keeps = flow ? flow.keeps : 1;
  const spends = new Float64Array(paths);
  for (let path = 0; path < paths; path++) {
    let discount = 1;
    let presentValue = 0;
    let otherValue = 0;
    let lowest = Infinity;
    for (let year = 1; year <= years; year++) {
      // The same order as the monthly loop: a month's growth, then that month's withdrawal.
      const shrink = 1 / growth[path * years + year - 1];
      const withdrawal = priceLevel[(year - 1) * 12] * (flow ? flow.share[year - 1] / keeps : 1);
      for (let month = 1; month <= 12; month++) {
        discount *= shrink;
        presentValue += withdrawal * discount;
        if (flow) {
          const costs = flow.bill[year - 1] + (month === 1 ? flow.cost[year - 1] : 0);
          otherValue += (flow.income[year - 1] - costs / keeps) * discount;
          lowest = Math.min(lowest, (portfolio + otherValue) / presentValue);
        }
      }
    }
    spends[path] = flow ? lowest : portfolio / presentValue;
  }
  return spends;
}

/** The success rate at `spend` (0 to 1): the share of paths whose sustainable spend covers it. `sorted` is `sustainableSpends`, ascending. */
export function successAt(sorted: Float64Array, spend: number): number {
  // Binary search for the first path that can fund the spend.
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] < spend) low = mid + 1;
    else high = mid;
  }
  return (sorted.length - low) / sorted.length;
}

/**
 * The highest whole-dollar monthly spend whose success rate is at least `target` (0 to 1).
 * `sorted` is `sustainableSpends`, ascending.
 */
export function spendForSuccess(sorted: Float64Array, target: number): number {
  return Math.max(0, Math.floor(sorted[sorted.length - pathsNeeded(sorted.length, target)]));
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
 * The longest the money lasts on at least this share of the paths, in months, up to the horizon. The share is
 * judged on the whole percentage it rounds to, as the risk verdict is, so at 0.9 the answer is the whole
 * horizon exactly when the success rate reads 90% or more.
 */
export function lastsOn({ paths, fundedMonths }: SimulationRun, share: number): number {
  return Int32Array.from(fundedMonths).sort()[paths - pathsNeeded(paths, share - 0.005)];
}

/** The share of paths on which the money lasts to the end of each year, from 1 at the start to the success rate at the horizon. */
export function oddsByYear({ paths, years, fundedMonths }: SimulationRun): number[] {
  return Array.from({ length: years + 1 }, (_, year) => {
    let lasting = 0;
    for (const months of fundedMonths) if (months >= year * 12) lasting++;
    return lasting / paths;
  });
}
