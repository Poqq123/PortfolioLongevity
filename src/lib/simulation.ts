import { buildCashFlow, type CashFlow } from "./cashflow";
import { feeKeeps, noExtras, type Extras } from "./extras";
import { INFLATION_GAPS, surprisesAt, YEARS } from "./history";
import { HISTORY_RUN, INFLATION_DRIFT, ORIGINAL_MODEL, type MarketModel } from "./models";
import {
  inputs,
  priceLevels,
  runWithdrawals,
  scenarioReturn,
  yearlyAmounts,
  type Assumptions,
  type Basis,
  type Guardrails,
  type MarketPath,
  type ScenarioKey
} from "./projection";

/**
 * How many market paths each simulation runs. The more there are, the less the results depend on which ones were drawn:
 * with 5,000, two sets mostly agree within a year on how long the money lasts. With 1,000 they could be 3 or more apart.
 */
export const SIMULATION_PATHS = 5_000;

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

/**
 * The random draws behind every path and year. They depend only on the seed, so they're drawn once and reused,
 * whichever model turns them into markets. Path p, year y (from 1) sits at `p × yearsPerPath + y − 1`.
 */
export interface NormalDraws {
  paths: number;
  yearsPerPath: number;
  /** Standard normals for the returns. */
  z: Float64Array;
  /** Standard normals for the inflation. */
  inflation: Float64Array;
  /** Which year of history each year repeats, counted from the first. */
  history: Uint8Array;
}

/** Other streams of random numbers for the same seed, so that the returns don't depend on what else is drawn. */
const INFLATION_STREAM = 0x5bd1e995;
const HISTORY_STREAM = 0x1b873593;

export function drawNormals(seed: number, paths: number = SIMULATION_PATHS, yearsPerPath: number = MAX_YEARS): NormalDraws {
  const count = paths * yearsPerPath;
  const history = new Uint8Array(count);
  const random = mulberry32(seed ^ HISTORY_STREAM);
  for (let i = 0; i < count; i++) {
    // Each path starts in a random year and goes on from there, until chance moves it to another. After the last year
    // comes the first, so that every year is as likely as any other.
    const jump = random() * HISTORY_RUN < 1 || i % yearsPerPath === 0;
    history[i] = jump ? Math.floor(random() * YEARS.length) : (history[i - 1] + 1) % YEARS.length;
  }
  return { paths, yearsPerPath, z: normals(seed, count), inflation: normals(seed ^ INFLATION_STREAM, count), history };
}

function normals(seed: number, count: number): Float64Array {
  const random = mulberry32(seed);
  const z = new Float64Array(count);
  for (let i = 0; i < z.length; i += 2) {
    // Box–Muller: two uniforms give two independent standard normals. 1 − u keeps the log away from 0.
    const radius = Math.sqrt(-2 * Math.log(1 - random()));
    const angle = 2 * Math.PI * random();
    z[i] = radius * Math.cos(angle);
    if (i + 1 < z.length) z[i + 1] = radius * Math.sin(angle);
  }
  return z;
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

/** Monthly growth factors for every simulated path, plus the planned prices, income and costs they all share. */
export interface SimulatedMarkets {
  reserve?: number;
  target?: number;
  paths: number;
  /** How many years the markets cover. */
  years: number;
  /**
   * The plan's last year. The markets can run past it, to see how long the money really lasts. Everything a plan is
   * judged on stops here, so what comes after it changes none of that.
   */
  horizon: number;
  /** Path p, year y (from 1) sits at `growth[p × years + y − 1]`. */
  growth: Float64Array;
  priceLevel: Float64Array;
  /**
   * How each path's prices compare with the planned `priceLevel` after each year, or null when inflation doesn't vary:
   * path p after y years (from 0) sits at `drift[p × (years + 1) + y]`.
   */
  drift: Float64Array | null;
  flow: CashFlow | null;
}

/** One of the simulated paths. */
export const marketPath = ({ years, growth, priceLevel, drift, flow }: SimulatedMarkets, path: number): MarketPath => ({
  growth,
  growthStart: path * years,
  priceLevel,
  drift,
  driftStart: path * (years + 1),
  flow
});

/**
 * Turns the draws into yearly returns with ln(1 + R) = ln(1 + r) + σ × surprise. The surprises are standard normal, or
 * with the history model, how the year it repeats compares with the average one. Inflation stays at the input, or drifts
 * around it: ln(1 + inflation) is off by a gap that partly carries over from year to year, or by the gap in the year
 * it repeats. Each path's prices are as likely to end above the planned ones as below them.
 *
 * A stress scenario keeps its fixed years, inflation included; only the other years are drawn at random. Fees come out
 * of every year. With a `horizon` before the last of the `years`, a plan's own years go exactly as they do without the
 * ones after it.
 */
export function simulateMarkets(
  draws: NormalDraws,
  { rate, volatility, inflation, years }: Pick<Assumptions, "rate" | "volatility" | "inflation" | "years">,
  scenario: ScenarioKey = "steady",
  extras: Extras = noExtras,
  horizon: number = years,
  model: MarketModel = ORIGINAL_MODEL
): SimulatedMarkets {
  const { paths, yearsPerPath } = draws;
  if (years > yearsPerPath) throw new RangeError(`The draws cover ${yearsPerPath} years, not ${years}.`);
  const growth = simulateGrowth(draws, { rate, volatility }, years, scenario, extras, model);
  const priceLevel = priceLevels(inflation, years, scenario);
  const drift = model === "steady" ? null : driftPrices(draws, years, scenario, model);
  return { paths, years, horizon, growth, priceLevel, drift, reserve:extras.reserve,target:(extras.target??90)/100, flow: buildCashFlow(extras, rate, priceLevel, years, horizon) };
}

/** The growth in `simulateMarkets`, which nothing about prices, income or costs changes. */
export function simulateGrowth(
  { paths, yearsPerPath, z, history }: NormalDraws,
  { rate, volatility }: Pick<Assumptions, "rate" | "volatility">,
  years: number,
  scenario: ScenarioKey,
  { fee }: Extras,
  model: MarketModel
): Float64Array {
  const keeps = feeKeeps(fee);
  // The same expression as the steady projection, so zero volatility reproduces it exactly.
  const monthly = (percent: number) => ((1 + percent / 100) * keeps) ** (1 / 12);
  const median = monthly(rate);
  const sigma = logVolatility(rate, volatility) / 12;
  const surprises = model === "history" ? surprisesAt(volatility) : null;
  // A stress scenario's fixed years, and 0 for the ones drawn at random.
  const fixed = Float64Array.from({ length: years }, (_, index) => {
    const percent = scenarioReturn(scenario, index + 1);
    return percent === null ? 0 : monthly(percent);
  });

  const growth = new Float64Array(paths * years);
  for (let path = 0; path < paths; path++) {
    for (let year = 1; year <= years; year++) {
      const draw = path * yearsPerPath + year - 1;
      growth[path * years + year - 1] = fixed[year - 1] || median * Math.exp(sigma * (surprises ? surprises[history[draw]] : z[draw]));
    }
  }
  return growth;
}

/** Where inflation that isn't the planned one takes prices, for `SimulatedMarkets.drift`. */
function driftPrices(
  { paths, yearsPerPath, inflation, history }: NormalDraws,
  years: number,
  scenario: ScenarioKey,
  model: Exclude<MarketModel, "steady">
): Float64Array {
  const { spread, carry } = INFLATION_DRIFT;
  // What's new each year is this much, so that with what carries over the gaps settle at `spread`.
  const fresh = spread * Math.sqrt(1 - carry * carry);
  const planned = Array.from({ length: years }, (_, index) => scenarioReturn(scenario, index + 1) !== null);
  const drift = new Float64Array(paths * (years + 1));
  for (let path = 0; path < paths; path++) {
    const start = path * (years + 1);
    drift[start] = 1;
    let gap = 0;
    let total = 0;
    for (let year = 1; year <= years; year++) {
      const draw = path * yearsPerPath + year - 1;
      if (planned[year - 1]) gap = 0;
      else gap = model === "history" ? INFLATION_GAPS[history[draw]] : carry * gap + fresh * inflation[draw];
      total += gap;
      drift[start + year] = Math.exp(total);
    }
  }
  return drift;
}

export interface SimulationRun {
  paths: number;
  /** As in `SimulatedMarkets`: the years the run covers, and the plan's last one. */
  years: number;
  horizon: number;
  /** Spending alone, without any ending reserve. */
  fundingRate?: number;
  /** Share of paths that fund every month and any requested reserve. */
  successRate: number;
  /** Fully funded months on each path, past the horizon too. */
  fundedMonths: Int32Array;
  /** Each path's nominal balance by year (path p, year y at `p × (years + 1) + y`), when recorded. */
  balances: Float64Array | null;
  priceLevel: Float64Array;
  /** As in `SimulatedMarkets`. */
  drift: Float64Array | null;
  /** With guardrails, how low each path's spending went before its money ran out, as a share of the starting spend. */
  lowestSpend: Float64Array | null;
}

/** Compare in the price level of this path at the horizon, even when simulations continue. */
function goalMet(markets: SimulatedMarkets, path:number, result:ReturnType<typeof runWithdrawals>) {
  const {years,horizon,reserve,drift,priceLevel}=markets;
  if(result.fundedMonths<horizon*12) return false;
  if(!reserve) return true;
  const prices=priceLevel[horizon*12]*(drift?.[path*(years+1)+horizon]??1);
  return result.horizonBalance / prices + 1e-6 >= reserve;
}

/** Test the full goal for one path. */
export function pathLasts(
  markets: SimulatedMarkets,
  portfolio: number,
  spend: number,
  guardrails: Guardrails | null
): (path: number) => boolean {
  const { horizon } = markets;
  const plan = { portfolio, spend, years: horizon, guardrails };
  const amounts = yearlyAmounts(plan, markets);
  return path => goalMet(markets,path,runWithdrawals(plan, marketPath(markets, path), {}, amounts));
}

/** The share of paths on which the money lasts the whole horizon, from 0 to 1, when nothing else about the run matters. */
export function successRateOf(markets: SimulatedMarkets, portfolio: number, spend: number, guardrails: Guardrails | null): number {
  const lasts = pathLasts(markets, portfolio, spend, guardrails);
  let successes = 0;
  for (let path = 0; path < markets.paths; path++) if (lasts(path)) successes++;
  return successes / markets.paths;
}

/** Runs one spending plan through every simulated path, with the same cash flow as `project()`. */
export function runSimulation(
  markets: SimulatedMarkets,
  portfolio: number,
  spend: number,
  { recordBalances = false, guardrails = null }: { recordBalances?: boolean; guardrails?: Guardrails | null } = {}
): SimulationRun {
  const { paths, years, horizon, priceLevel, drift } = markets;
  const plan = { portfolio, spend, years, horizon, guardrails };
  const amounts = yearlyAmounts(plan, markets);
  const fundedMonths = new Int32Array(paths);
  const balances = recordBalances ? new Float64Array(paths * (years + 1)) : null;
  const lowestSpend = guardrails ? new Float64Array(paths) : null;
  let successes = 0;
  let funded = 0;

  for (let path = 0; path < paths; path++) {
    const record = balances ? { balances, balancesStart: path * (years + 1) } : {};
    const outcome = runWithdrawals(plan, marketPath(markets, path), record, amounts);
    fundedMonths[path] = outcome.fundedMonths;
    if (lowestSpend) lowestSpend[path] = outcome.lowestSpend;
    if (outcome.fundedMonths >= horizon * 12) funded++;
    if (goalMet(markets,path,outcome)) successes++;
  }

  return { paths, years, horizon, fundingRate:funded/paths, successRate: successes / paths, fundedMonths, balances, priceLevel, drift, lowestSpend };
}

/** How many paths have to last for a success rate of at least `target` (0 to 1). */
export function pathsNeeded(paths: number, target: number): number {
  // The small allowance stops float noise in target × paths, such as 0.9 × 1,000 coming out a hair over 900,
  // from asking for one path too many.
  return Math.min(paths, Math.max(1, Math.ceil(target * paths - 1e-9)));
}

/**
 * Tells whether at least `target` (0 to 1) of the paths last, for one plan after another, running no more of them than it
 * takes to be sure. The paths that ran out in the last plan go first: when the next one falls short too, enough of those
 * settle it early.
 */
export function targetCheck(
  paths: number,
  target: number,
  order: number[] = Array.from({ length: paths }, (_, path) => path)
): (lasts: (path: number) => boolean) => boolean {
  const needed = pathsNeeded(paths, target);
  return lasts => {
    const lasting: number[] = [];
    const runOut: number[] = [];
    let next = 0;
    while (lasting.length < needed && runOut.length <= paths - needed) {
      const path = order[next++];
      (lasts(path) ? lasting : runOut).push(path);
    }
    order = runOut.concat(order.slice(next), lasting);
    return lasting.length >= needed;
  };
}

/**
 * The highest whole number up to `ceiling` at which at least `target` of the paths last, or 0 when none does.
 * A higher number has to make it harder for a path to last. The answer always reaches the target and one more
 * doesn't, checked against full runs, so the rare path that breaks that rule can't make it wrong.
 */
function highestLasting(paths: number, target: number, lastsAt: (amount: number) => (path: number) => boolean, ceiling: number): number {
  const needed = pathsNeeded(paths, target);
  // Bisection that only reruns the paths still in doubt. A path that lasts at some number should last at
  // any lower one, so a path that lasts at the top of the range lasts across all of it (`sure`), and one
  // that runs out at the bottom runs out across all of it (`gone`).
  let low = 0; // taken to reach the target, and `high` not to: both are checked below
  let high = ceiling;
  let sure: number[] = [];
  let gone: number[] = [];
  let open = Array.from({ length: paths }, (_, path) => path);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    const lasts = lastsAt(mid);
    const lastsAtMid: number[] = [];
    const runsOutAtMid: number[] = [];
    let next = 0;
    // Stop once the answer at `mid` is certain; the paths not run yet stay in doubt.
    while (
      next < open.length &&
      sure.length + lastsAtMid.length < needed &&
      sure.length + lastsAtMid.length + open.length - next >= needed
    ) {
      const path = open[next++];
      (lasts(path) ? lastsAtMid : runsOutAtMid).push(path);
    }
    const notRun = open.slice(next);
    if (sure.length + lastsAtMid.length >= needed) {
      low = mid;
      gone = gone.concat(runsOutAtMid);
      open = lastsAtMid.concat(notRun);
    } else {
      high = mid;
      sure = sure.concat(lastsAtMid);
      open = runsOutAtMid.concat(notRun);
    }
  }

  // Check the answer with every path, starting with the likeliest to run out. If it's wrong it's close, so look around it
  // in steps that double, and then between the last two.
  const check = targetCheck(paths, target, gone.concat(open, sure));
  const reaches = (amount: number) => check(lastsAt(amount));
  if (reaches(low)) {
    high = ceiling + 1;
    for (let step = 1; low < ceiling; step *= 2) {
      const next = Math.min(ceiling, low + step);
      if (!reaches(next)) {
        high = next;
        break;
      }
      low = next;
    }
  } else {
    high = low;
    for (let step = 1; high > 0; step *= 2) {
      low = Math.max(0, high - step);
      if (reaches(low)) break;
      high = low;
    }
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (reaches(mid)) low = mid;
    else high = mid;
  }
  return low;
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
  return highestLasting(markets.paths, target, spend => pathLasts(markets, portfolio, spend, guardrails), ceiling);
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
  const check = targetCheck(markets.paths, target);
  const reaches = (portfolio: number) => check(pathLasts(markets, portfolio, spend, guardrails));
  // It's rarely far above, so go up from the least in steps that double, and then look between the last two.
  let tooLittle = least;
  let enough = least;
  for (let more = step; !reaches(enough); more *= 2) {
    if (enough === most) return null;
    tooLittle = enough;
    enough = Math.min(most, enough + more);
  }
  while (enough - tooLittle > step) {
    const between = tooLittle + Math.floor((enough - tooLittle) / step / 2) * step;
    if (reaches(between)) enough = between;
    else tooLittle = between;
  }
  return enough;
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
export function hasPathFormula({ flow, horizon, reserve }: SimulatedMarkets): boolean {
  if (flow?.accounts || reserve) return false;
  return !flow || flow.keeps === 1 || flow.income.every((amount, index) => amount === 0 || index >= horizon);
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
 * ones each month sets, and it's below zero when the costs alone run the money out. Within a year the limit
 * only goes one way, so that's the one at the end of a year, or right after a one-off cost.
 */
export function sustainableSpends(markets: SimulatedMarkets, portfolio: number): Float64Array {
  if (!hasPathFormula(markets)) throw new Error("With both income and tax, search for the spend instead.");
  const { paths, years, horizon, growth, priceLevel, drift, flow } = markets;
  const keeps = flow ? flow.keeps : 1;
  const spends = new Float64Array(paths);
  for (let path = 0; path < paths; path++) {
    let discount = 1;
    let presentValue = 0;
    let otherValue = 0;
    let lowest = Infinity;
    for (let year = 1; year <= horizon; year++) {
      const shrink = 1 / growth[path * years + year - 1];
      const ratio = drift ? drift[path * (years + 1) + year - 1] : 1;
      const withdrawal = priceLevel[(year - 1) * 12] * ratio * (flow ? flow.share[year - 1] / keeps : 1);
      const bill = flow ? flow.bill[year - 1] + (ratio - 1) * flow.rising.bill[year - 1] : 0;
      const income = flow ? flow.income[year - 1] + (ratio - 1) * flow.rising.income[year - 1] : 0;
      // What a dollar at the end of the first month is worth, after that month's growth, and one at the end of every month.
      const two = shrink * shrink;
      const four = two * two;
      const eight = four * four;
      const first = discount * shrink;
      const all = first * ((1 + shrink) * (1 + two) * (1 + four + eight));
      if (flow) {
        const extra = income - bill / keeps;
        const cost = flow.cost[year - 1] * ratio;
        if (cost > 0) {
          otherValue -= (cost / keeps) * first;
          lowest = Math.min(lowest, (portfolio + otherValue + extra * first) / (presentValue + withdrawal * first));
        }
        otherValue += extra * all;
      }
      presentValue += withdrawal * all;
      if (flow) lowest = Math.min(lowest, (portfolio + otherValue) / presentValue);
      discount *= eight * four;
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

/** Linear interpolation between the closest ranks of an ascending array, or of one with just those in their places. */
export function percentile(sorted: ArrayLike<number>, p: number): number {
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.min(sorted.length - 1, lower + 1);
  return sorted[lower] + (position - lower) * (sorted[upper] - sorted[lower]);
}

/** A rank to put in its place, and the stretch of the array its value is in by then. */
interface Placing {
  rank: number;
  first: number;
  last: number;
}

/** What it takes for `percentile` to read these (ascending) from this many values: the ranks it needs, from the middle one out. */
function placingsFor(length: number, percentiles: readonly number[]): Placing[] {
  const ranks = [...new Set(percentiles.map(p => Math.floor((length - 1) * p)).flatMap(lower => [lower, Math.min(length - 1, lower + 1)]))];
  // Everything before a rank in its place is smaller and everything after it larger, so the next ones have less to go through.
  const order = (from: number, to: number, first: number, last: number): Placing[] => {
    if (from > to) return [];
    const middle = Math.ceil((from + to) / 2);
    const rank = ranks[middle];
    return [{ rank, first, last }, ...order(from, middle - 1, first, rank - 1), ...order(middle + 1, to, rank + 1, last)];
  };
  return order(0, ranks.length - 1, 0, length - 1);
}

/** Puts the values that belong at these ranks where sorting would, in a fraction of the time that sorting everything takes. */
function placeAll(values: Float64Array, placings: readonly Placing[]): void {
  for (const { rank, first, last } of placings) place(values, rank, first, last);
}

/** Hoare's quickselect: with this rank's value in its place, none before it is larger and none after it is smaller. */
function place(values: Float64Array, rank: number, first: number, last: number): void {
  while (first < last) {
    const pivot = values[rank];
    let low = first;
    let high = last;
    do {
      let larger = values[low];
      while (larger < pivot) larger = values[++low];
      let smaller = values[high];
      while (smaller > pivot) smaller = values[--high];
      if (low <= high) {
        values[low++] = smaller;
        values[high--] = larger;
      }
    } while (low <= high);
    if (high < rank) first = low;
    if (low > rank) last = high;
  }
}

/** Every path's balance after this many years: in future dollars, or in today's at the path's own prices. */
export function balancesAt({ paths, years, balances, priceLevel, drift }: SimulationRun, year: number, basis: Basis = "nominal"): Float64Array {
  if (!balances) throw new Error("This run didn't record its balances.");
  const price = basis === "real" ? priceLevel[year * 12] : 1;
  const own = basis === "real" ? drift : null;
  const column = new Float64Array(paths);
  for (let path = 0; path < paths; path++) {
    const at = path * (years + 1) + year;
    column[path] = balances[at] / (own ? price * own[at] : price);
  }
  return column;
}

const PERCENTILES = { p10: 0.1, p50: 0.5, p90: 0.9 } as const;

/** The 10th, 50th and 90th percentile balance across paths, for each year from the start. */
export type BalanceBand = Record<keyof typeof PERCENTILES, number[]>;

/** Percentile balances for every year of the plan. */
export function balanceBand(run: SimulationRun, basis: Basis): BalanceBand {
  const { p10, p50, p90 } = PERCENTILES;
  const placings = placingsFor(run.paths, [p10, p50, p90]);
  const band: BalanceBand = { p10: [], p50: [], p90: [] };
  for (let year = 0; year <= run.horizon; year++) {
    const balances = balancesAt(run, year, basis);
    placeAll(balances, placings);
    band.p10.push(percentile(balances, p10));
    band.p50.push(percentile(balances, p50));
    band.p90.push(percentile(balances, p90));
  }
  return band;
}

/** What's left at the plan's end in the median market: the last of the band's middle. */
export function medianLeft(run: SimulationRun): Record<Basis, number> {
  const { p50 } = PERCENTILES;
  const placings = placingsFor(run.paths, [p50]);
  const left = (basis: Basis) => {
    const balances = balancesAt(run, run.horizon, basis);
    placeAll(balances, placings);
    return percentile(balances, p50);
  };
  return { nominal: left("nominal"), real: left("real") };
}

/**
 * The longest the money lasts on at least this share of the paths, in months, for as long as the run goes. The share
 * uses the exact required count. Duration is about funding alone, independent of the ending reserve.
 */
export function lastsOn({ paths, years, fundedMonths }: SimulationRun, share: number): number {
  const needed = pathsNeeded(paths, share);
  const lasting = new Int32Array(years * 12 + 1);
  for (const months of fundedMonths) lasting[months]++;
  // From the longest down, until there are enough.
  let months = years * 12;
  for (let count = lasting[months]; count < needed; count += lasting[months]) months--;
  return months;
}

/**
 * The share of paths on which the money lasts to the end of each year the run covers, from 1 at the start. It's the
 * success rate at the horizon, and goes on falling after that.
 */
export function oddsByYear({ paths, years, fundedMonths }: SimulationRun): number[] {
  const runOut = new Int32Array(years + 1);
  for (const months of fundedMonths) runOut[Math.floor(months / 12)]++;
  const odds: number[] = [];
  let lasting = paths;
  for (let year = 0; year <= years; year++) {
    odds.push(lasting / paths);
    // These are gone before the next year ends.
    lasting -= runOut[year];
  }
  return odds;
}
