import { lifetimeYears } from "./ages";
import { lifetimeFor } from "./couple";
import { aloneLess, describeBill, describeChange, describeCost, describePay, type MonthlyFlow } from "./extras";
import { capitalize, outlastsAll } from "./format";
import { closestMix } from "./mix";
import { MODELS, modelDefinition, type MarketModel } from "./models";
import { currency, formatInput, scenarios, type Assumptions, type Basis, type Guardrails } from "./projection";
import {
  hasPathFormula,
  lastsOn,
  MAX_YEARS,
  medianLeft,
  oddsByYear,
  runSimulation,
  searchSpendForSuccess,
  simulateGrowth,
  simulateMarkets,
  spendForSuccess,
  SUCCESS_TARGET,
  sustainableSpends,
  type NormalDraws,
  type SimulatedMarkets
} from "./simulation";
import type { OddsPlan } from "./storage";

const guardrailsOf = ({ flexible, maxCut }: Pick<OddsPlan, "flexible" | "maxCut">) => (flexible ? { maxCut } : null);

/**
 * How many years a plan's simulations cover. They run past its end, to see how long the money really lasts: until the
 * longest life it's for could be over, or without ages for as long as the draws go.
 */
export const yearsCovered = ({ values: { years }, ages }: Pick<OddsPlan, "values" | "ages">): number =>
  Math.max(years, ages ? lifetimeYears(ages, MAX_YEARS) : MAX_YEARS);

/**
 * How many of those years durations are told over. For a younger partner the simulations go on after you'd be 120,
 * which only the odds over both your lifetimes need.
 */
export const yearsShown = ({ values, ages }: Pick<OddsPlan, "values" | "ages">): number =>
  yearsCovered({ values, ages: ages && { ...ages, partner: null } });

/** The markets a plan is run through, past its end. */
export const marketsFor = ({ values, ages, scenario, extras, model }: OddsPlan, draws: NormalDraws): SimulatedMarkets =>
  simulateMarkets(draws, { ...values, years: yearsCovered({ values, ages }) }, scenario, extras, values.years, model);

/** How far below the market return to test a plan, in percentage points a year. */
const SHORTFALL = 1;

/** A plan's simulated markets when they earn less than it assumes. */
export interface LowerMarkets {
  /** How much less, in percentage points, and the market return that leaves, in percent. */
  points: number;
  rate: number;
  markets: SimulatedMarkets;
}

/** How a plan does in them. */
export interface LowerReturns extends Pick<LowerMarkets, "points" | "rate"> {
  fundingRate?:number;
  successRate: number;
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months, past the plan's end too. */
  lasts: number;
  /** The chance the money lasts to the end of each year, from year 0 and on past the plan's end. */
  odds: number[];
}

type Usual = Pick<Assumptions, "rate" | "volatility">;
type Setup = Pick<OddsPlan, "scenario" | "extras" | "model">;

/**
 * A plan's simulated markets with a lower market return every year, except in a stress scenario's fixed years.
 * Everything else stays the same, and so does what guardrails expect, since nobody is told beforehand. Null when the
 * return isn't lower.
 */
function marketsEarning(
  rate: number,
  markets: SimulatedMarkets,
  { rate: usual, volatility }: Usual,
  { scenario, extras, model }: Setup,
  draws: NormalDraws
): LowerMarkets | null {
  if (rate >= usual) return null;
  const growth = simulateGrowth(draws, { rate, volatility }, markets.years, scenario, extras, model);
  return { points: Math.round((usual - rate) * 10) / 10, rate, markets: { ...markets, growth } };
}

/** A plan's simulated markets with a point off the market return. Null at a 0% return. */
export const marketsEarningLess = (markets: SimulatedMarkets, usual: Usual, setup: Setup, draws: NormalDraws): LowerMarkets | null =>
  // Rounded to the slider's step, so 8.3 − 1 doesn't come out as 7.300000000000001.
  marketsEarning(Math.max(0, Math.round((usual.rate - SHORTFALL) * 10) / 10), markets, usual, setup, draws);

/** A plan's simulated markets at the forecast for a mix like its own. Null when the plan already expects no more. */
export const marketsAsForecast = (markets: SimulatedMarkets, usual: Usual, setup: Setup, draws: NormalDraws): LowerMarkets | null =>
  marketsEarning(closestMix(usual.volatility).forecast, markets, usual, setup, draws);

/** How a plan comes out when its markets earn less. */
export function withLowerReturns(
  { points, rate, markets }: LowerMarkets,
  { portfolio, spend }: Pick<Assumptions, "portfolio" | "spend">,
  guardrails: Guardrails | null
): LowerReturns {
  const run = runSimulation(markets, portfolio, spend, { guardrails });
  return { points, rate, fundingRate:run.fundingRate, successRate: run.successRate, lasts: lastsOn(run, markets.target ?? SUCCESS_TARGET), odds: oddsByYear(run) };
}

/** How long a plan lasts in each market model, from the same random draws. */
export function modelOutcomes(plan: Omit<OddsPlan, "model">, draws: NormalDraws): Record<MarketModel, Pick<Outcome, "lasts" | "successRate">> {
  const { portfolio, spend } = plan.values;
  const guardrails = guardrailsOf(plan);
  const outcomes = MODELS.map(({ key }) => {
    const run = runSimulation(marketsFor({ ...plan, model: key }, draws), portfolio, spend, { guardrails });
    return [key, { lasts: lastsOn(run, (plan.extras.target??90)/100), successRate: run.successRate }];
  });
  return Object.fromEntries(outcomes);
}

/** How many saved plans fit side by side with the one on screen. */
export const MAX_COMPARED = 3;

/** What plans are compared on. */
export interface Outcome {
  fundingRate?:number;
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months. It can go past the horizon, and is shown up to `yearsShown`. */
  lasts: number;
  successRate: number;
  /** The chance it lasts as long as the people it's for, or null without ages. */
  lifetime: number | null;
  /** The highest monthly spend with 90% success. */
  successSpend: number;
  /** What's left at the horizon in the median market. */
  left: Record<Basis, number>;
}

/** How a plan comes out in these markets, worked out as the page does for the plan on screen. */
export function outcomeOf(plan: OddsPlan, draws: NormalDraws): Outcome {
  const { portfolio, spend } = plan.values;
  const guardrails = guardrailsOf(plan);
  const markets = marketsFor(plan, draws);
  const run = runSimulation(markets, portfolio, spend, { recordBalances: true, guardrails });
  return {
    lasts: lastsOn(run, markets.target ?? SUCCESS_TARGET),
    fundingRate:run.fundingRate,
    successRate: run.successRate,
    lifetime: lifetimeFor(plan, markets, run, guardrails),
    successSpend: guardrails || !hasPathFormula(markets)
      ? searchSpendForSuccess(markets, portfolio, markets.target ?? SUCCESS_TARGET, guardrails)
      : spendForSuccess(sustainableSpends(markets, portfolio).sort(), markets.target ?? SUCCESS_TARGET),
    left: medianLeft(run)
  };
}

/** What income pays for once the savings are gone, a month. */
export interface IncomeAfter {
  covers: number;
  spending: number;
}

/**
 * Income keeps arriving after the savings are gone. This is what it covers in the first whole year without them, of the
 * spending planned for then, whether that's before the plan's end or after it. Null when there's none by then, or when
 * the savings outlast all the years shown.
 */
export function incomeAfterSavings(
  plan: Pick<OddsPlan, "values" | "ages">,
  { flow, priceLevel }: Pick<SimulatedMarkets, "flow" | "priceLevel">,
  lasts: number,
  basis: Basis
): IncomeAfter | null {
  const shown = yearsShown(plan);
  if (!flow || outlastsAll(lasts, shown)) return null;
  const year = Math.min(Math.floor(lasts / 12) + 2, shown) - 1;
  if (flow.income[year] <= 0) return null;
  const price = priceLevel[year * 12];
  const shownPrice = basis === "real" ? price : 1;
  return {
    covers: (flow.income[year] * flow.keeps) / shownPrice,
    spending: (plan.values.spend * price * flow.share[year] + flow.bill[year]) / shownPrice
  };
}

const percent = (key: "rate" | "volatility" | "inflation") => ({ values }: OddsPlan) => formatInput(key, values[key]);
const money = (key: "portfolio" | "spend") => ({ values }: OddsPlan) => currency(values[key]);
const list = (parts: readonly string[]) => parts.map(capitalize).join("; ") || "None";
const flows = (items: readonly MonthlyFlow[], describe: (item: MonthlyFlow, age: number | null) => string, age: number | null) =>
  list(items.filter(({ monthly }) => monthly > 0).map(item => describe(item, age) + (item.rises ? "" : ", not rising with inflation")));

/** Everything that sets a plan's odds, as it reads in a table. */
const SETUP: readonly { label: string; read: (plan: OddsPlan) => string }[] = [
  { label: "Savings", read: money("portfolio") },
  { label: "Monthly spending", read: money("spend") },
  {
    label: "Years to plan for",
    read: ({ values: { years }, ages }) => (ages ? `${years} years, to ${ages.you + years}` : `${years} years`)
  },
  { label: "Your age", read: ({ ages }) => (ages ? String(ages.you) : "Not set") },
  { label: "Partner’s age", read: ({ ages, extras }) => (ages && ages.partner !== null ? `${ages.partner}, ${aloneLess(extras)}% less spending for one` : "Not set") },
  { label: "Market return", read: percent("rate") },
  { label: "Volatility", read: percent("volatility") },
  { label: "Inflation", read: percent("inflation") },
  { label: "Stress test", read: ({ scenario }) => scenarios.find(({ key }) => key === scenario)?.shortLabel ?? scenario },
  { label: "Market model", read: ({ model }) => modelDefinition(model).label },
  { label: "Spending rule", read: ({ flexible, maxCut }) => (flexible ? `Guardrails, cuts up to ${maxCut}%` : "Fixed") },
  { label: "Income", read: ({ extras, ages }) => flows(extras.incomes, describePay, ages?.you ?? null) },
  { label: "Regular costs", read: ({ extras, ages }) => flows(extras.bills, describeBill, ages?.you ?? null) },
  { label: "Later spending", read: ({ extras, ages }) => list(extras.change ? [describeChange(extras.change, ages?.you ?? null)] : []) },
  {
    label: "One-off costs",
    read: ({ extras, ages }) => list(extras.costs.filter(({ amount }) => amount > 0).map(cost => describeCost(cost, ages?.you ?? null)))
  },
  { label:"Ending goal", read:({extras})=>currency(extras.reserve??0) },
  { label:"Tax treatment", read:({extras})=>extras.taxIncluded?"Included by BracketWise":"Local rates" },
  { label:"Wages", read:({extras})=>list(extras.incomes.flatMap(i=>i.wage?[(i.name||currency(i.monthly))+(i.wage==="extend"?" · extendable":" · fixed dates")]:[])) },
  { label:"Invest excess income", read:({extras})=>extras.accounts?["Taxable","Traditional IRA","Roth"][extras.accounts.surplus]:"Pooled" },
  { label:"Accounts", read:({extras})=>extras.accounts ? extras.accounts.order.map(i=>["Taxable","Traditional","Roth"][i]+" "+currency(extras.accounts!.balances[i])+" at "+extras.accounts!.rates[i]+"%").join(" → ") : "Pooled"},
  { label: "Tax rate", read: ({ extras }) => `${extras.tax}%` },
  { label: "Annual fee", read: ({ extras }) => `${extras.fee}%` }
];

/** What sets these plans apart, with one row for each input they don't share. */
export const differences = (plans: readonly OddsPlan[]): { label: string; values: string[] }[] =>
  SETUP.map(({ label, read }) => ({ label, values: plans.map(read) })).filter(({ values }) => new Set(values).size > 1);
