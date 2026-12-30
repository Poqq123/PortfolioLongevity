import { accountYear, grossDraw, resizeAccounts, type Ledger, type Triple } from "./accounts";
import { AGE_URL_KEYS, parseAges, writeAges, type Ages } from "./ages";
import { buildCashFlow, drawFor, firstYearIncome, lastingIncome, type CashFlow } from "./cashflow";
import { EXTRA_URL_KEYS, feeKeeps, hasCashFlow, noExtras, parseExtras, returnAfterFee, taxKeeps, writeExtras, type Extras } from "./extras";
import { isMarketModel, ORIGINAL_MODEL, type MarketModel } from "./models";

export const inputs = [
  {
    key: "portfolio",
    label: "Savings",
    hint: "Everything you have invested that you’ll draw from.",
    min: 100_000,
    max: 10_000_000,
    step: 10_000,
    initial: 3_000_000,
    low: "$100k",
    high: "$10M"
  },
  {
    key: "spend",
    label: "Monthly spending",
    hint: "What you spend each month in year 1. It rises with inflation every year.",
    // Wide enough that the 3% rule on the smallest portfolio and the max sustainable spend on the
    // largest (at default returns) both fit, so the spend shortcuts never fall outside it.
    min: 100,
    max: 50_000,
    step: 100,
    initial: 12_000,
    low: "$100",
    high: "$50k"
  },
  {
    key: "rate",
    label: "Market return",
    hint: "Long-run compound growth per year, before inflation and fees. Stock/bond mixes have historically earned ~7–10%.",
    min: 0,
    max: 15,
    step: 0.1,
    initial: 8,
    low: "0%",
    high: "15%"
  },
  {
    key: "volatility",
    label: "Volatility",
    hint: "How far yearly returns typically swing from the average. Stock/bond mixes run ~10–12%, all stocks ~15–20%.",
    min: 0,
    max: 25,
    step: 0.1,
    initial: 12,
    low: "0%",
    high: "25%"
  },
  {
    key: "inflation",
    label: "Inflation",
    hint: "How fast living costs rise each year. Historically ~2.5–3.5%.",
    min: 0,
    max: 10,
    step: 0.1,
    initial: 3,
    low: "0%",
    high: "10%"
  },
  {
    key: "years",
    label: "Years to plan for",
    hint: "How many years the money needs to last.",
    min: 10,
    max: 80,
    step: 1,
    initial: 60,
    low: "10 years",
    high: "80 years"
  }
] as const;

export type InputKey = typeof inputs[number]["key"];
export type Assumptions = Record<InputKey, number>;
/** What the steady and stress-scenario projections use: every input except volatility, which only the simulations read. */
export type PlanInputs = Omit<Assumptions, "volatility">;
export type Basis = "nominal" | "real";
export type ScenarioKey = "steady" | "early_bear" | "stagflation" | "lost_decade";

export interface ScenarioDefinition {
  key: ScenarioKey;
  label: string;
  shortLabel: string;
  summary: string;
}

export const scenarios: readonly ScenarioDefinition[] = [
  {
    key: "steady",
    label: "Steady returns",
    shortLabel: "None",
    summary: "No rough start added."
  },
  {
    key: "early_bear",
    label: "Early crash (−20% in year 1, −10% in year 2)",
    shortLabel: "Early crash",
    summary: "Tests sequence-of-returns risk: a sharp drop in years 1–2 forces you to sell while prices are down, permanently shrinking what’s left to recover."
  },
  {
    key: "stagflation",
    label: "Stagflation (0% returns and +3% inflation, years 1–3)",
    shortLabel: "Stagflation",
    summary: "Three years of flat returns plus an inflation spike that permanently raises your monthly costs."
  },
  {
    key: "lost_decade",
    label: "Flat start (0% returns, years 1–5)",
    shortLabel: "Flat 5 years",
    summary: "Five years of zero growth while withdrawals keep rising with inflation; normal returns resume in year 6."
  }
] as const;

export const defaults = Object.fromEntries(inputs.map(input => [input.key, input.initial])) as Assumptions;

/** Whether a value names one of the market scenarios. */
export function isScenarioKey(value: unknown): value is ScenarioKey {
  return scenarios.some(item => item.key === value);
}

/** Whether a value can seed the simulations: any whole number that fits in 32 bits. */
export function isSeed(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 0xffff_ffff;
}

/**
 * Flexible spending: Guyton–Klinger guardrails with a floor. Once a year, spending moves against the
 * withdrawal rate (a year's spending over the balance) when it drifts too far from where it started.
 */
export interface Guardrails {
  /** The deepest cut allowed, in percent below the starting spend in today's dollars. */
  maxCut: number;
}

/** The deepest-cut slider. */
export const maxCutInput = { min: 5, max: 50, step: 5, initial: 20 } as const;

/**
 * The guardrail settings (Guyton and Klinger, 2006): a withdrawal rate more than 20% above its starting
 * value cuts spending 10%, one more than 20% below raises it 10%, and there are no cuts in the final 15 years.
 */
export const GUARDRAILS = { upper: 1.2, lower: 0.8, step: 0.1, noCutYears: 15 } as const;

/** A deepest cut from a link or a stored value, kept on the slider's range and steps. */
export function clampMaxCut(rawValue: number): number {
  const { min, max, step, initial } = maxCutInput;
  if (!Number.isFinite(rawValue)) return initial;
  return Math.min(max, Math.max(min, Math.round(rawValue / step) * step));
}

export const currency = (amount: number) => amount.toLocaleString("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
});
export const compactMoney = (amount: number, digits = 2) => amount.toLocaleString("en-US", {
  style: "currency", currency: "USD", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: digits
});
/** An amount in as few characters as still says enough: "$1.8M", "$933K". */
export const shortMoney = (amount: number) => compactMoney(amount, amount < 1_000_000 ? 0 : 1);

export function formatInput(key: InputKey, value: number) {
  if (key === "portfolio" || key === "spend") return currency(value);
  if (key === "years") return value + " years";
  return value.toFixed(1) + "%";
}

/** The slider settings (range, step, end labels) for one input. */
export function inputConfig(key: InputKey) {
  const config = inputs.find(item => item.key === key);
  if (!config) throw new Error(`Unknown input: ${key}`);
  return config;
}

export function clampInput(key: InputKey, rawValue: number): number {
  const config = inputs.find(item => item.key === key);
  if (!config || !Number.isFinite(rawValue)) return defaults[key];
  const clamped = Math.min(config.max, Math.max(config.min, rawValue));
  if (key === "years" || key === "portfolio" || key === "spend") {
    return Math.round(clamped);
  }
  return Math.round(clamped * 10) / 10;
}

const MONEY_UNITS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mil: 1e6, million: 1e6 };

export type AmountKind = "money" | "years" | "percent";

/** What can follow the number in each kind of box. */
const SUFFIX: Record<AmountKind, RegExp> = {
  money: /^(k|thousand|mm|mil|million|m)?(?:\/mo|\/month)?$/,
  years: /^(?:y|yrs?|years?)?$/,
  percent: /^(?:%|percent)?$/
};

/**
 * The number typed into a box, before it's fitted to the slider: "$1.5M", "250k", "1,500,000",
 * "7.5%", "30 years". Null when it can't be read for certain, so a typo never passes for another amount.
 */
export function parseAmount(kind: AmountKind, text: string): number | null {
  const compact = text.toLowerCase().replace(/\s+/g, "").replace(/\u2212/g, "-");
  // Commas only count as thousands separators, so "1,5" isn't taken for 15.
  const match = /^(-?)(\$?)(-?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(.*)$/.exec(compact);
  if (!match) return null;
  const [, minus, dollar, innerMinus, digits, suffix] = match;
  if (minus && innerMinus) return null;

  if (dollar && kind !== "money") return null;
  const unit = SUFFIX[kind].exec(suffix);
  if (!unit) return null;

  const amount = Number(digits.replace(/,/g, "")) * (unit[1] ? MONEY_UNITS[unit[1]] : 1);
  return minus || innerMinus ? -amount : amount;
}

/** The number typed into a box, or null when it can't be read or is outside the box's range. */
export function parseWithin(kind: AmountKind, text: string, { min, max }: { min: number; max: number }): number | null {
  const amount = parseAmount(kind, text);
  return amount !== null && amount >= min && amount <= max ? amount : null;
}

/** What kind of amount an input's box holds. */
export function inputKind(key: InputKey): AmountKind {
  if (key === "portfolio" || key === "spend") return "money";
  return key === "years" ? "years" : "percent";
}

export interface YearPoint {
  accounts?: Ledger;
  year: number;
  startBalance: Record<Basis, number>;
  monthlySpend: Record<Basis, number>;
  growth: Record<Basis, number>;
  /** What came out of the portfolio. Negative when income beyond the spending was invested. */
  withdrawn: Record<Basis, number>;
  /** What came in from outside the portfolio. */
  income: Record<Basis, number>;
  /** The year's regular costs, on top of the monthly spending. */
  bills: Record<Basis, number>;
  /** One-off costs due, on top of both. */
  cost: Record<Basis, number>;
  /** Tax on the year's withdrawals and income. */
  tax: Record<Basis, number>;
  balance: Record<Basis, number>;
  depletedMonth: number | null;
}

/** Everything due in a year on top of the monthly spending: regular and one-off costs. */
export const otherCosts = (row: YearPoint, basis: Basis) => row.bills[basis] + row.cost[basis];

/** When a plan first draws on the portfolio, and how much of it that takes. */
export interface FirstWithdrawal {
  /** The first plan year that income doesn't cover. */
  year: number;
  /**
   * What the portfolio has to pay in a year from then on, in percent of what it holds by then with steady returns.
   * Only income that lasts for the rest of the plan counts, since the portfolio takes over from the rest.
   */
  rate: number;
  /** Whether some of that year's income stops later, so the rate leaves it out. */
  leavesOut: boolean;
  /** Whether regular costs are part of it. */
  hasBills: boolean;
}

export interface Benchmarks {
  /** The plan's first withdrawal, or null when income covers all of its spending. */
  firstWithdrawal: FirstWithdrawal | null;
  /** The rate of that withdrawal, or 0 without one. */
  initialWithdrawalRate: number;
  /** The same rate at the max sustainable spend. */
  maxWithdrawalRate: number;
  /** The yearly return after inflation and fees, in percent. */
  realReturnRate: number;
  /** Monthly spending whose first withdrawal is 4% (or 3%) of the portfolio a year. */
  standard4PercentSpend: number;
  conservative3PercentSpend: number;
  rule4Withdrawal: FirstWithdrawal | null;
  rule3Withdrawal: FirstWithdrawal | null;
  /**
   * The highest monthly spend that lasts the whole horizon: exact under steady returns, whole
   * dollars under a stress scenario. Round it down, never up, before spending it.
   */
  maxSustainableSpend: number;
  /**
   * The highest monthly spend that ends the horizon with the starting buying power intact
   * (under steady returns it never dips below it). 0 when no spend does.
   */
  capitalPreservingSpend: number;
  spendDeltaToSustainable: number;
}

/**
 * The highest whole-dollar monthly spend from 0 to `upper` for which `works` holds, or 0 if none
 * does. `works` must hold up to some spend and fail above it: spending more never helps.
 */
function highestSpend(works: (monthlySpend: number) => boolean, upper: number): number {
  if (!works(0)) return 0;
  let low = 0;
  let high = Math.ceil(upper);
  if (works(high)) return high;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (works(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/**
 * The first withdrawal at any monthly spend. Returns are steady whatever the scenario and spending is fixed, so a rate
 * means the same thing in all of them.
 */
export function firstWithdrawals(
  values: PlanInputs,
  extras: Extras = noExtras,
  market: MarketPath = scenarioMarket(values, "steady", extras)
): (monthlySpend: number) => FirstWithdrawal | null {
  const { portfolio, years } = values;
  const { priceLevel, flow } = market;
  const keeps = taxKeeps(extras.tax);

  return monthlySpend => {
    for (let year = 1; year <= years; year++) {
      const price = priceLevel[(year - 1) * 12];
      const bills = flow ? flow.bill[year - 1] : 0;
      const due = monthlySpend * price * (flow ? flow.share[year - 1] : 1) + bills;
      const income = flow ? flow.income[year - 1] : 0;
      // Less than a cent is rounding, not a withdrawal.
      if (drawFor(due, income, keeps) < 0.01) continue;

      let balance = portfolio;
      let opening = extras.accounts;
      if (year > 1) {
        const balances = new Float64Array(year);
        const result = runWithdrawals({ portfolio, spend: monthlySpend, years: year - 1 }, market, { balances });
        if (opening && result.accountEnd) opening = {...opening,balances:result.accountEnd};
        balance = balances[year - 1];
      }
      const lasting = lastingIncome(extras, year, years, price);
      return {
        year,
        // One-off costs can use the money up before it's first needed for spending.
        rate: balance > 0 ? ((opening ? grossDraw(opening,due-lasting*keeps) : drawFor(due, lasting, keeps)) * 12 / balance) * 100 : Infinity,
        leavesOut: income - lasting >= 0.01,
        hasBills: bills > 0
      };
    }
    return null;
  };
}

/** The monthly spend a withdrawal rule starts from: the most whose first withdrawal is `percent` of the portfolio a year. */
function ruleSpend(values: PlanInputs, percent: 3 | 4, extras: Extras): number {
  const { portfolio, years } = values;
  const keeps = taxKeeps(extras.tax);
  const market = scenarioMarket(values, "steady", extras);
  const { priceLevel, flow } = market;
  const first = firstWithdrawals(values, extras, market);

  if(extras.accounts) {
    return highestSpend(s => (first(s)?.rate ?? 0) <= percent, portfolio+firstYearIncome(extras));
  }
  const fromYearOne = ((portfolio * (percent / 100)) / 12 + lastingIncome(extras, 1, years, 1)) * keeps - (flow ? flow.bill[0] : 0);
  if (!flow || first(fromYearOne)?.year === 1) return Math.max(0, fromYearOne);

  // Income covers that in year 1, as pay from work does, so the rule waits for the first year it doesn't. The more a
  // plan spends, the earlier that is: go through the years from the first, and in the range of spending that first
  // draws on the portfolio in each, look for the most the rule allows. Within a range, spending more only raises the rate.
  const allows = (monthlySpend: number) => (first(monthlySpend)?.rate ?? 0) <= percent;
  let top = Infinity;
  for (let year = 1; year <= years; year++) {
    // The most this year's income covers, in today's dollars.
    const covered = (flow.income[year - 1] * keeps - flow.bill[year - 1]) / (priceLevel[(year - 1) * 12] * flow.share[year - 1]);
    if (covered >= top) continue;
    const lowest = Math.max(0, Math.floor(covered + 0.01) + 1);
    // Year 1's range has no top, and the check above has ruled it out.
    if (year > 1 && lowest <= top && allows(lowest)) {
      return highestSpend(monthlySpend => monthlySpend <= lowest || allows(monthlySpend), Math.floor(top));
    }
    top = covered;
  }
  return Math.max(0, Math.floor(top));
}

export function calculateBenchmarks(
  values: PlanInputs,
  scenario: ScenarioKey = "steady",
  guardrails: Guardrails | null = null,
  extras: Extras = noExtras
): Benchmarks {
  const { portfolio, spend, inflation, years } = values;
  const rate = returnAfterFee(values.rate, extras.fee);
  const r = rate / 100;
  const g = inflation / 100;
  const first = firstWithdrawals(values, extras);
  const firstWithdrawal = first(spend);
  const realReturnRate = ((1 + r) / (1 + g) - 1) * 100;

  const standard4PercentSpend = ruleSpend(values, 4, extras);
  const conservative3PercentSpend = ruleSpend(values, 3, extras);

  const monthlyRate = (1 + r) ** (1 / 12) - 1;
  const cashFlowFactor = Math.abs(r) < 1e-9 ? 12 : r / monthlyRate;

  let annuityFactor: number;
  if (Math.abs(r - g) < 1e-9) {
    annuityFactor = years * (1 + r) ** (years - 1);
  } else {
    annuityFactor = ((1 + r) ** years - (1 + g) ** years) / (r - g);
  }

  let maxSustainableSpend = annuityFactor > 0
    ? (portfolio * (1 + r) ** years) / (cashFlowFactor * annuityFactor)
    : 0;

  let capitalPreservingSpend = r > g
    ? (portfolio * (r - g)) / cashFlowFactor
    : 0;

  // The closed forms above assume steady returns and fixed spending paid for by the portfolio alone. A stress
  // scenario changes returns and inflation year by year, guardrails and planned changes move the spending, and
  // income pays part of it, so search the projection instead. Spending the whole portfolio every month on top of the income
  // fails both tests, which bounds the search.
  if (scenario !== "steady" || guardrails || hasCashFlow(extras)) {
    const run = (monthlySpend: number) => project({ ...values, spend: monthlySpend }, scenario, guardrails, extras);
    const income = firstYearIncome(extras);
    maxSustainableSpend = highestSpend(monthlySpend => run(monthlySpend).fullyFunded, portfolio + income);
    capitalPreservingSpend = highestSpend(
      monthlySpend => run(monthlySpend).rows[years].balance.real >= portfolio,
      portfolio + income
    );
  }

  return {
    firstWithdrawal,
    initialWithdrawalRate: firstWithdrawal?.rate ?? 0,
    maxWithdrawalRate: first(maxSustainableSpend)?.rate ?? 0,
    realReturnRate,
    standard4PercentSpend,
    conservative3PercentSpend,
    rule4Withdrawal: first(standard4PercentSpend),
    rule3Withdrawal: first(conservative3PercentSpend),
    maxSustainableSpend,
    capitalPreservingSpend,
    spendDeltaToSustainable: maxSustainableSpend - spend
  };
}

/**
 * What each spend shortcut built on the benchmarks sets the monthly spend to. The rules round to the
 * nearest dollar; the limits round down, since a dollar over either of them breaks it.
 */
export function shortcutSpends(benchmarks: Benchmarks) {
  return {
    rule3: Math.round(benchmarks.conservative3PercentSpend),
    rule4: Math.round(benchmarks.standard4PercentSpend),
    preserve: Math.max(0, Math.floor(benchmarks.capitalPreservingSpend)),
    max: Math.floor(benchmarks.maxSustainableSpend)
  };
}

/** A stress scenario's fixed market return (percent) for this year, or null in a year that earns the normal market return. */
export function scenarioReturn(scenario: ScenarioKey, year: number): number | null {
  if (scenario === "early_bear") {
    if (year === 1) return -20;
    if (year === 2) return -10;
  } else if (scenario === "stagflation") {
    if (year <= 3) return 0;
  } else if (scenario === "lost_decade") {
    if (year <= 5) return 0;
  }
  return null;
}

/** Inflation (percent) for this year: stagflation adds 3 points in years 1–3. */
function scenarioInflation(scenario: ScenarioKey, year: number, baseInflation: number): number {
  return scenario === "stagflation" && year <= 3 ? baseInflation + 3 : baseInflation;
}

/**
 * The cumulative price level after k months (k = 0 … years × 12), so `levels[0]` is 1 and
 * `levels[(y − 1) × 12]` is the level at the start of year y, when spending steps up to match it.
 */
export function priceLevels(inflation: number, years: number, scenario: ScenarioKey): Float64Array {
  const levels = new Float64Array(years * 12 + 1);
  levels[0] = 1;
  if (scenario === "steady") {
    // Closed-form powers keep long steady horizons exact against the annuity formulas.
    const annual = 1 + inflation / 100;
    for (let year = 1; year <= years; year++) {
      for (let month = 1; month <= 12; month++) {
        levels[(year - 1) * 12 + month] = annual ** (year - 1 + month / 12);
      }
    }
  } else {
    for (let year = 1; year <= years; year++) {
      const start = levels[(year - 1) * 12];
      const annual = 1 + scenarioInflation(scenario, year, inflation) / 100;
      for (let month = 1; month <= 12; month++) {
        levels[(year - 1) * 12 + month] = start * annual ** (month / 12);
      }
    }
  }
  return levels;
}

/** One path through the markets: what the money earns each year and what prices do each month. */
export interface MarketPath {
  /** Monthly growth factor in each year: year y reads `growth[growthStart + y − 1]`. */
  growth: Float64Array;
  growthStart?: number;
  /** Cumulative price level after each month, as built by `priceLevels`. */
  priceLevel: Float64Array;
  /**
   * How prices compare with `priceLevel` at the start of each year, when inflation isn't the planned one: 1.1 is 10%
   * higher, and year y reads `drift[driftStart + y − 1]`. Null or missing keeps to the planned prices. Yearly rows are
   * only written for those.
   */
  drift?: Float64Array | null;
  driftStart?: number;
  /** Income, costs and planned changes in spending. Null or missing leaves the portfolio to pay for steady spending. */
  flow?: CashFlow | null;
}

/** What a withdrawal plan spends: the starting monthly spend, raised with inflation, and optionally guardrails. */
export interface SpendingPlan extends Pick<PlanInputs, "portfolio" | "spend" | "years"> {
  /**
   * The plan's last year, when the markets run past it to see how long the money really lasts. Guardrails aim for
   * this year, and after it spending just keeps its buying power. It's the last of the `years` when missing.
   */
  horizon?: number;
  /** Null or missing keeps spending fixed in today's dollars. */
  guardrails?: Guardrails | null;
}

export interface WithdrawalOutcome {
  horizonBalance: number;
  accountEnd?: Triple;
  fundedMonths: number;
  depletionYear: number | null;
  depletionMonthInYear: number | null;
  /**
   * How low guardrails took spending before the money ran out: the lowest year's monthly spend in today's
   * dollars, as a share of the starting spend. Always 1 without guardrails.
   */
  lowestSpend: number;
}

/** What a run writes down as it goes. All of it is optional, so the simulations only pay for what they read. */
export interface WithdrawalRecord {
  /** Gets one full row per year, year 1 onward. */
  rows?: YearPoint[];
  /** Gets the starting portfolio at `balancesStart`, then each year's ending nominal balance at `balancesStart + year`. */
  balances?: Float64Array;
  balancesStart?: number;
  /** Gets what it takes to go on from the end of year y at `y × STATE_SIZE`, for `PartWay`. */
  states?: Float64Array;
}

/** A plan's cash flow in each of its years at the planned prices, which is the same on every path. */
interface YearlyAmounts {
  /** Each month's spending. */
  spending: Float64Array;
  /**
   * What's due each month besides it, less the income left after tax: the part that follows prices and the part that
   * doesn't. A path where prices run higher only has more of the first.
   */
  rising: Float64Array;
  steady: Float64Array;
  /** One-off costs, which follow prices. */
  costs: Float64Array;
  /** What guardrails weigh against each other: the year's spending, and what's still to come, in the same two parts. */
  watched: Float64Array;
  risingAhead: Float64Array;
  steadyAhead: Float64Array;
}

export function yearlyAmounts({ spend, years }: SpendingPlan, { priceLevel, flow }: Pick<MarketPath, "priceLevel" | "flow">): YearlyAmounts {
  const [spending, rising, steady, costs, watched, risingAhead, steadyAhead] = Array.from({ length: 7 }, () => new Float64Array(years));
  for (let index = 0; index < years; index++) {
    const atPrice = spend * priceLevel[index * 12];
    spending[index] = atPrice * (flow ? flow.share[index] : 1);
    watched[index] = 12 * atPrice * (flow ? flow.shareAhead[index] : 1);
    if (!flow) continue;
    rising[index] = flow.rising.bill[index] - flow.rising.income[index] * flow.keeps;
    steady[index] = flow.bill[index] - flow.income[index] * flow.keeps - rising[index];
    costs[index] = flow.cost[index];
    risingAhead[index] = flow.rising.ahead[index];
    steadyAhead[index] = flow.ahead[index] - risingAhead[index];
  }
  return { spending, rising, steady, costs, watched, risingAhead, steadyAhead };
}

/** How many numbers it takes to go on from the end of a year: the balance, the spending level and the three accounts. */
export const STATE_SIZE = 5;

/** Where to go on from in an earlier run. */
interface PartWay {
  /** The first year to run. */
  year: number;
  /** What that run recorded, with the end of year y at `states[y × STATE_SIZE]`. */
  states: Float64Array;
  /** The withdrawal rate it started with, which guardrails go on comparing with. */
  startRate: number;
}

/**
 * The withdrawal rate guardrails watch, at the start of a plan: a year's spending over what's left. When future costs
 * outweigh what's left there's nothing to spend from, so it's endless.
 */
export function startingRate(portfolio: number, { watched, steadyAhead, risingAhead }: YearlyAmounts): number {
  const resources = portfolio + steadyAhead[0] + risingAhead[0];
  return resources > 0 ? watched[0] / resources : Infinity;
}

/** The balance after twelve months of growth with the same draw at the end of each, in one step. */
function yearEnd(balance: number, growth: number, draw: number): number {
  const two = growth * growth;
  const four = two * two;
  const eight = four * four;
  // By then every dollar drawn would have grown to 1 + growth + growth² + … + growth¹¹.
  return balance * (eight * four) - draw * ((1 + growth) * (1 + two) * (1 + four + eight));
}

/** Below this many dollars at the end of a year, it's gone through month by month to see whether the money runs out in it. */
const CLOSE_CALL = 1;

/** A year month by month: how many months the money covers in full, and what's left. The first it can't takes all there is. */
function monthByMonth(balance: number, growth: number, firstDraw: number, draw: number): { funded: number; left: number } {
  for (let month = 1; month <= 12; month++) {
    const grown = balance * growth;
    const wanted = month === 1 ? firstDraw : draw;
    if (grown + 0.000001 < wanted) return { funded: month - 1, left: 0 };
    balance = Math.max(0, grown - wanted);
  }
  return { funded: 12, left: balance };
}

/** How a year of a plan went. */
interface YearRun {
  accounts?: Ledger;
  year: number;
  /** The spending in today's dollars, as a share of the starting one before any planned change. */
  level: number;
  /** The monthly growth factor. */
  growth: number;
  start: number;
  end: number;
  firstDraw: number;
  draw: number;
  /** How many months were funded, and the one the money ran out in, if it did. */
  funded: number;
  depletedMonth: number | null;
}

/** A year's row in the yearly table. Those are only made at the planned prices. */
function yearRow({ spend }: SpendingPlan, { priceLevel, flow }: MarketPath, run: YearRun): YearPoint {
  const { year, level, growth, start, end, firstDraw, draw, funded, depletedMonth } = run;
  const startPrice = priceLevel[(year - 1) * 12];
  const planned = spend * level * (flow ? flow.share[year - 1] : 1);
  const [income, bill, cost] = flow ? [flow.income[year - 1], flow.bill[year - 1], flow.cost[year - 1]] : [0, 0, 0];
  const taxed = flow ? 1 - flow.keeps : 0;
  const total = { growth: 0, withdrawn: 0, withdrawnReal: 0, incomeReal: 0, tax: 0, taxReal: 0 };
  let balance = start;
  for (let month = 1; month <= 12; month++) {
    const price = priceLevel[(year - 1) * 12 + month];
    const grown = balance * growth;
    // The month the money runs out in still takes what's left, and later ones nothing.
    const payment = run.accounts ? run.accounts.payments[month-1] ?? 0 :
      month <= funded || month === depletedMonth ? Math.min(month === 1 ? firstDraw : draw, grown) : 0;
    const tax = income * taxed + (run.accounts ? run.accounts.taxes[month-1] ?? 0 : Math.max(0,payment) * taxed);
    total.growth += grown - balance;
    total.withdrawn += payment;
    total.withdrawnReal += payment / price;
    total.incomeReal += income / price;
    total.tax += tax;
    total.taxReal += tax / price;
    balance = grown - payment;
  }

  const startReal = start / startPrice;
  const endReal = end / priceLevel[year * 12];
  return {
    year,
    ...(run.accounts ? {accounts: run.accounts} : {}),
    startBalance: { nominal: start, real: startReal },
    // Spending keeps pace with the price level, so its buying power stays at the starting amount
    // unless guardrails or a planned change move it.
    monthlySpend: { nominal: planned * startPrice, real: planned },
    growth: { nominal: total.growth, real: endReal - startReal + total.withdrawnReal },
    withdrawn: { nominal: total.withdrawn, real: total.withdrawnReal },
    income: { nominal: income * 12, real: total.incomeReal },
    bills: { nominal: bill * 12, real: (bill * 12) / startPrice },
    cost: { nominal: cost, real: cost / startPrice },
    tax: { nominal: total.tax, real: total.taxReal },
    balance: { nominal: end, real: endReal },
    depletedMonth
  };
}

/**
 * The monthly cash flow behind every projection and every simulated path. The balance compounds
 * monthly and the withdrawal comes out at the end of each month. Spending steps up with inflation at the
 * start of each year, and guardrails, if any, adjust it then too. A month counts as funded only if the full
 * withdrawal is covered; the first month that isn't pays out whatever is left and marks when the money ran out.
 *
 * A planned change moves spending from its year on, and guardrails work from that new level. Regular costs are
 * due every month on top of that, whatever the spending does, and one-off costs with the first month of their
 * year. Tax comes on top of what the portfolio pays out, and out of income before it's spent. Income pays for
 * spending and costs before the portfolio does, and what's left over is invested. Once the money has run out
 * the plan has failed: income still arrives, but no later month counts as funded.
 *
 * To run a plan through thousands of paths, work out its yearly `amounts` once and pass them along. With a `start`, it
 * goes on from the end of a year in an earlier run, and only the months from there on are counted.
 */
export function runWithdrawals(
  plan: SpendingPlan,
  market: MarketPath,
  { rows, balances, balancesStart = 0, states }: WithdrawalRecord = {},
  amounts: YearlyAmounts = yearlyAmounts(plan, market),
  start?: PartWay
): WithdrawalOutcome {
  const { portfolio, years, horizon = years, guardrails = null } = plan;
  const { growth, growthStart = 0, priceLevel, drift = null, driftStart = 0, flow = null } = market;
  const { spending, rising, steady, costs, watched, risingAhead, steadyAhead } = amounts;
  const keeps = flow ? flow.keeps : 1;
  const floor = guardrails ? 1 - guardrails.maxCut / 100 : 1;
  const startRate = start ? start.startRate : startingRate(portfolio, amounts);
  const firstYear = start ? start.year : 1;
  const before = (firstYear - 1) * STATE_SIZE;
  const accounts=flow?.accounts;
  const ledger: Triple | undefined = accounts ? [...resizeAccounts(accounts,portfolio).balances] : undefined;
  let horizonBalance = 0;
  let balance = start ? start.states[before] : portfolio;
  let fundedMonths = 0;
  let depletionYear: number | null = null;
  let depletionMonthInYear: number | null = null;
  // Spending in today's dollars as a share of the starting spend: 1 unless guardrails move it.
  let level = start ? start.states[before + 1] : 1;
  let lowestSpend = level;
  if (start && ledger) for (let i = 0; i < 3; i++) ledger[i] = start.states[before + 2 + i];
  if (balances) balances[balancesStart] = portfolio;

  for (let year = firstYear; year <= years; year++) {
    const monthlyGrowth = growth[growthStart + year - 1];
    // How prices compare with the planned ones, which is 1 unless inflation varies.
    const ratio = drift ? drift[driftStart + year - 1] : 1;

    if (guardrails && year > 1 && year <= horizon) {
      // The rate is above another one when the year's spending is more than that takes of what's left. What's ahead
      // is expected to follow the planned inflation from wherever prices are by now.
      const yearly = watched[year - 1] * ratio;
      const left = Math.max(0, balance + steadyAhead[year - 1] + risingAhead[year - 1] * ratio);
      // 1. After a year the market lost money, skip the inflation raise if the withdrawal rate is above
      //    where it started: spending stays the same in future dollars.
      if (growth[growthStart + year - 2] < 1 && yearly * level > startRate * left) {
        const lastPrice = priceLevel[(year - 2) * 12] * (drift ? drift[driftStart + year - 2] : 1);
        level *= lastPrice / (priceLevel[(year - 1) * 12] * ratio);
      }
      // 2. The guardrails: cut spending when the withdrawal rate has climbed too far above where it
      //    started (except near the end of the horizon), raise it when the rate has fallen too far below.
      if (yearly * level > startRate * GUARDRAILS.upper * left) {
        if (horizon - year + 1 > GUARDRAILS.noCutYears) level *= 1 - GUARDRAILS.step;
      } else if (yearly * level < startRate * GUARDRAILS.lower * left && startRate < Infinity) {
        level *= 1 + GUARDRAILS.step;
      }
      // 3. Never below the floor.
      level = Math.max(level, floor);
      if (depletionYear === null) lowestSpend = Math.min(lowestSpend, level);
    }

    // What the portfolio has to pay each month; below zero, the month adds to it.
    const due = spending[year - 1] * ratio * level + steady[year - 1] + rising[year - 1] * ratio;
    const cost = costs[year - 1] * ratio;
    const draw = drawFor(due, 0, keeps);
    const firstDraw = cost === 0 ? draw : drawFor(due + cost, 0, keeps);
    const startBalance = balance;
    let funded = 0;
    let annual: Ledger | undefined;
    if (depletionYear === null) {
      if (ledger && accounts) {
        const result=accountYear(accounts,ledger,monthlyGrowth,due+cost,due,rows?priceLevel:undefined,(year-1)*12);
        annual=result.log;
        balance=result.left;
        funded=result.funded;
      } else {
      // Growth and draws stay the same all year, so if there's money left at the end of it there was enough every month.
      const end = cost === 0 ? yearEnd(balance, monthlyGrowth, draw) : 0;
      if (end > CLOSE_CALL) {
        funded = 12;
        balance = end;
      } else {
        ({ funded, left: balance } = monthByMonth(balance, monthlyGrowth, firstDraw, draw));
      }
      }
      fundedMonths += funded;
      if (funded < 12) {
        depletionYear = year;
        depletionMonthInYear = funded + 1;
      }
    }
    if (year === horizon) horizonBalance=balance;
    if (balances) balances[balancesStart + year] = balance;
    if (states) {
      const at = year * STATE_SIZE;
      states[at] = balance;
      states[at + 1] = level;
      if (ledger) for (let i = 0; i < 3; i++) states[at + 2 + i] = ledger[i];
    }

    if (rows) {
      const depletedMonth = depletionYear === year ? depletionMonthInYear : null;
      rows.push(yearRow(plan, market, { accounts: annual, year, level, growth: monthlyGrowth, start: startBalance, end: balance, firstDraw, draw, funded, depletedMonth }));
    } else if (depletionYear !== null) {
      // Nothing changes any more once the money is gone.
      balances?.fill(0, balancesStart + year + 1, balancesStart + years + 1);
      break;
    }
  }

  return { fundedMonths, depletionYear, depletionMonthInYear, lowestSpend, horizonBalance, accountEnd:ledger };
}

/** The deterministic market for a scenario: the market return every year, except a stress scenario's fixed opening years, less the fee. */
function scenarioMarket({ rate, inflation, years }: PlanInputs, scenario: ScenarioKey, extras: Extras): MarketPath {
  const growth = new Float64Array(years);
  const keeps = feeKeeps(extras.fee);
  for (let year = 1; year <= years; year++) {
    growth[year - 1] = ((1 + (scenarioReturn(scenario, year) ?? rate) / 100) * keeps) ** (1 / 12);
  }
  const priceLevel = priceLevels(inflation, years, scenario);
  return { growth, priceLevel, flow: buildCashFlow(extras, rate, priceLevel, years) };
}

export function project(
  values: PlanInputs,
  scenario: ScenarioKey = "steady",
  guardrails: Guardrails | null = null,
  extras: Extras = noExtras
) {
  const { portfolio, spend, years } = values;
  const rows: YearPoint[] = [{
    year: 0,
    ...(extras.accounts ? {accounts:{end:extras.accounts.balances,draws:[0,0,0] as Triple,realDraws:[0,0,0] as Triple,payments:[],taxes:[]}} : {}),
    startBalance: { nominal: portfolio, real: portfolio },
    monthlySpend: { nominal: spend, real: spend },
    growth: { nominal: 0, real: 0 },
    balance: { nominal: portfolio, real: portfolio },
    withdrawn: { nominal: 0, real: 0 },
    income: { nominal: 0, real: 0 },
    bills: { nominal: 0, real: 0 },
    cost: { nominal: 0, real: 0 },
    tax: { nominal: 0, real: 0 },
    depletedMonth: null
  }];
  const { fundedMonths, depletionYear, depletionMonthInYear } = runWithdrawals(
    { portfolio, spend, years, guardrails },
    scenarioMarket(values, scenario, extras),
    { rows }
  );

  const total = { nominal: 0, real: 0 };
  const totalGrowth = { nominal: 0, real: 0 };
  for (let year = 1; year <= years; year++) {
    const row = rows[year];
    total.nominal += row.withdrawn.nominal;
    total.real += row.withdrawn.real;
    totalGrowth.nominal += row.growth.nominal;
    totalGrowth.real += row.growth.real;
  }

  return {
    rows,
    total,
    totalGrowth,
    fundedMonths,
    fullyFunded: fundedMonths === years * 12,
    depletionYear,
    depletionMonthInYear
  };
}

export type Projection = ReturnType<typeof project>;

export interface RuleComparisonProjections {
  custom: Projection;
  rule4: Projection;
  rule3: Projection;
  rule4MonthlySpend: number;
  rule3MonthlySpend: number;
}

export function projectRuleComparison(
  values: PlanInputs,
  scenario: ScenarioKey = "steady",
  guardrails: Guardrails | null = null,
  extras: Extras = noExtras
): RuleComparisonProjections {
  const rule4MonthlySpend = ruleSpend(values, 4, extras);
  const rule3MonthlySpend = ruleSpend(values, 3, extras);
  return {
    custom: project(values, scenario, guardrails, extras),
    rule4: project({ ...values, spend: rule4MonthlySpend }, scenario, guardrails, extras),
    rule3: project({ ...values, spend: rule3MonthlySpend }, scenario, guardrails, extras),
    rule4MonthlySpend,
    rule3MonthlySpend
  };
}

/** The link parameter that carries each input. */
export const PARAM_MAP: Record<InputKey, string> = {
  portfolio: "p",
  spend: "s",
  rate: "r",
  volatility: "v",
  inflation: "i",
  years: "y"
};

/** Every query parameter a link to a plan can carry. */
const URL_KEYS = [...Object.values(PARAM_MAP), "basis", "scenario", "seed", "cut", "model", ...EXTRA_URL_KEYS, ...AGE_URL_KEYS];

/**
 * Whether a query string carries any part of a plan, so the page opens what the link says rather than
 * a plan kept in the browser. Other parameters, such as a campaign tag, don't count.
 */
export function hasUrlState(search: string): boolean {
  const params = new URLSearchParams(search);
  return URL_KEYS.some(key => params.has(key));
}

export function parseUrlState(search: string): {
  values: Assumptions;
  basis?: Basis;
  scenario?: ScenarioKey;
  seed?: number;
  /** Only links made with guardrails on carry them. */
  guardrails?: Guardrails;
  extras: Extras;
  ages: Ages | null;
  /** Links from before there was a choice don't name one, and neither do links that use the original. */
  model?: MarketModel;
} {
  const params = new URLSearchParams(search);
  const values: Assumptions = { ...defaults };
  (Object.keys(PARAM_MAP) as InputKey[]).forEach(key => {
    const raw = params.get(PARAM_MAP[key]);
    if (raw !== null && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        values[key] = clampInput(key, parsed);
      }
    }
  });
  const rawBasis = params.get("basis");
  const basis: Basis | undefined = rawBasis === "real" || rawBasis === "nominal" ? rawBasis : undefined;
  const rawScenario = params.get("scenario");
  const scenario = isScenarioKey(rawScenario) ? rawScenario : undefined;
  // The simulation seed, written out in plain digits.
  const rawSeed = params.get("seed");
  const seed = rawSeed !== null && /^\d{1,10}$/.test(rawSeed) && isSeed(Number(rawSeed))
    ? Number(rawSeed)
    : undefined;
  // Guardrails are on when the link names a deepest cut; anything that isn't a number leaves them off.
  const rawCut = params.get("cut");
  const cut = rawCut !== null && rawCut.trim() !== "" ? Number(rawCut) : Number.NaN;
  const guardrails = Number.isFinite(cut) ? { maxCut: clampMaxCut(cut) } : undefined;

  const rawModel = params.get("model");
  const model = isMarketModel(rawModel) ? rawModel : undefined;

  return { values, basis, scenario, seed, guardrails, extras: parseExtras(params), ages: parseAges(params), model };
}

export function buildUrlSearch(
  values: Assumptions,
  basis: Basis,
  scenario: ScenarioKey,
  seed: number,
  guardrails: Guardrails | null = null,
  extras: Extras = noExtras,
  ages: Ages | null = null,
  model: MarketModel = ORIGINAL_MODEL
): string {
  const params = new URLSearchParams();
  (Object.keys(PARAM_MAP) as InputKey[]).forEach(key => {
    params.set(PARAM_MAP[key], String(values[key]));
  });
  // Always written: a missing basis reads as the app's default (today's dollars).
  params.set("basis", basis);
  if (scenario !== "steady") params.set("scenario", scenario);
  // Always written too, so a shared link replays the same simulated markets.
  params.set("seed", String(seed));
  if (guardrails) params.set("cut", String(guardrails.maxCut));
  if (model !== ORIGINAL_MODEL) params.set("model", model);
  writeExtras(params, extras);
  writeAges(params, ages);
  return "?" + params.toString();
}

export function rowsToCsv(
  rows: YearPoint[],
  basis: Basis,
  rule4Rows?: YearPoint[],
  rule3Rows?: YearPoint[],
  /** The chance the money lasts to the end of each year, from year 0. */
  odds?: readonly number[],
  /** How old you are in year 1, for a column with your age. */
  age: number | null = null
): string {
  const basisLabel = basis === "real" ? "Today's Dollars (Real)" : "Future Dollars (Nominal)";
  // Income, costs and taxes get a column only when there are some.
  const hasIncome = rows.some(row => row.income.nominal > 0);
  const hasCosts = rows.some(row => otherCosts(row, "nominal") > 0);
  const hasTax = rows.some(row => row.tax.nominal > 0);
  const columns = [
    "Year",
    ...(age === null ? [] : ["Age at Start of Year"]),
    `Starting Balance (${basisLabel})`,
    `Custom Monthly Spend (${basisLabel})`,
    ...(hasIncome ? [`Annual Income (${basisLabel})`] : []),
    ...(hasCosts ? [`Other Costs (${basisLabel})`] : []),
    ...(hasTax ? [`Annual Taxes (${basisLabel})`] : []),
    `Investment Growth (${basisLabel})`,
    `Annual Withdrawn (${basisLabel})`,
    `Custom Ending Balance (${basisLabel})`,
    ...(odds ? ["Chance It Lasts (% of simulated markets)"] : [])
  ];
  if (rule4Rows && rule3Rows) {
    columns.push(`Standard 4% Rule Ending Balance (${basisLabel})`);
    columns.push(`Conservative 3% Rule Ending Balance (${basisLabel})`);
  }
  if(rows[0]?.accounts) for (const name of ["Taxable","Traditional IRA","Roth"]) {
    columns.push(name+" gross draw less deposits ("+basisLabel+")", name+" balance ("+basisLabel+")");
  }
  columns.push("Status");

  const body = rows.map((row, index) => {
    const status = row.year === 0
      ? "Initial"
      : row.depletedMonth !== null
        ? `Depleted in Month ${row.depletedMonth}`
        : row.balance[basis] <= 0
          ? "Exhausted"
          : "Funded";
    const line: (string | number)[] = [
      row.year === 0 ? "Start" : row.year,
      ...(age === null ? [] : [age + Math.max(0, row.year - 1)]),
      Math.round(row.startBalance[basis]),
      Math.round(row.monthlySpend[basis]),
      ...(hasIncome ? [Math.round(row.income[basis])] : []),
      ...(hasCosts ? [Math.round(otherCosts(row, basis))] : []),
      ...(hasTax ? [Math.round(row.tax[basis])] : []),
      Math.round(row.growth[basis]),
      Math.round(row.withdrawn[basis]),
      Math.round(row.balance[basis]),
      ...(odds ? [((odds[row.year] ?? 0) * 100).toFixed(2)] : [])
    ];
    if (rule4Rows && rule3Rows) {
      line.push(Math.round(rule4Rows[index]?.balance[basis] ?? 0));
      line.push(Math.round(rule3Rows[index]?.balance[basis] ?? 0));
    }
    if(rows[0]?.accounts) for(let i=0;i<3;i++){
      const amount=row.accounts?.end[i] ?? 0;
      const scale=basis==="real" && row.balance.nominal ? row.balance.real/row.balance.nominal : 1;
      line.push(Math.round((basis==="real"?row.accounts?.realDraws:row.accounts?.draws)?.[i]??0), Math.round(amount*scale));
    }
    line.push(`"${status}"`);
    return line.join(",");
  });

  return [columns.join(","), ...body].join("\n");
}
