import { lifetimeOdds, lifetimeYears, type Ages } from "./ages";
import { describeBill, describeChange, describeCost, describePay, type MonthlyFlow } from "./extras";
import { capitalize } from "./format";
import { MODELS, modelDefinition, type MarketModel } from "./models";
import { currency, formatInput, scenarios, type Basis } from "./projection";
import {
  balanceBands,
  hasPathFormula,
  lastsOn,
  MAX_YEARS,
  runSimulation,
  searchSpendForSuccess,
  simulateMarkets,
  spendForSuccess,
  SUCCESS_TARGET,
  sustainableSpends,
  type NormalDraws
} from "./simulation";
import type { OddsPlan } from "./storage";

const guardrailsOf = ({ flexible, maxCut }: Pick<OddsPlan, "flexible" | "maxCut">) => (flexible ? { maxCut } : null);

/** How far below the market return to test a plan, in percentage points a year. */
const SHORTFALL = 1;

/** How a plan does when markets earn less than it assumes. */
export interface LowerReturns {
  /** How much less, in percentage points, and the market return that leaves, in percent. */
  points: number;
  rate: number;
  successRate: number;
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months. */
  lasts: number;
}

/**
 * The same simulated markets with a point off the market return every year, except in a stress scenario's fixed
 * years. Guardrails go on expecting what the plan does, since nobody is told beforehand. Null at a 0% return.
 */
export function withLowerReturns(plan: Omit<OddsPlan, "ages">, draws: NormalDraws): LowerReturns | null {
  const { values, scenario, extras, model } = plan;
  // Rounded to the slider's step, so 8.3 − 1 doesn't come out as 7.300000000000001.
  const rate = Math.max(0, Math.round((values.rate - SHORTFALL) * 10) / 10);
  if (rate >= values.rate) return null;
  const lower = simulateMarkets(draws, { ...values, rate }, scenario, extras, values.years, model);
  const { flow } = simulateMarkets({ ...draws, paths: 0 }, values, scenario, extras);
  const run = runSimulation({ ...lower, flow }, values.portfolio, values.spend, { guardrails: guardrailsOf(plan) });
  return { points: Math.round((values.rate - rate) * 10) / 10, rate, successRate: run.successRate, lasts: lastsOn(run, 0.9) };
}

/** The chance the money lasts as long as the people it's for: the same markets, run past the horizon for as long as anyone could live. */
export function lifetimeChance(plan: Omit<OddsPlan, "ages">, ages: Ages, draws: NormalDraws): number {
  const { values, scenario, extras, model } = plan;
  const years = Math.max(values.years, lifetimeYears(ages, MAX_YEARS));
  const life = simulateMarkets(draws, { ...values, years }, scenario, extras, values.years, model);
  return lifetimeOdds(runSimulation(life, values.portfolio, values.spend, { guardrails: guardrailsOf(plan) }), ages);
}

/** How long a plan lasts in each market model, from the same random draws. */
export function modelOutcomes(plan: Omit<OddsPlan, "ages" | "model">, draws: NormalDraws): Record<MarketModel, Pick<Outcome, "lasts" | "successRate">> {
  const { values, scenario, extras } = plan;
  const guardrails = guardrailsOf(plan);
  const outcomes = MODELS.map(({ key }) => {
    const run = runSimulation(simulateMarkets(draws, values, scenario, extras, values.years, key), values.portfolio, values.spend, { guardrails });
    return [key, { lasts: lastsOn(run, 0.9), successRate: run.successRate }];
  });
  return Object.fromEntries(outcomes);
}

/** How many saved plans fit side by side with the one on screen. */
export const MAX_COMPARED = 3;

/** What plans are compared on. */
export interface Outcome {
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months. */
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
  const { values: { portfolio, spend, years }, ages } = plan;
  const guardrails = guardrailsOf(plan);
  const markets = simulateMarkets(draws, plan.values, plan.scenario, plan.extras, years, plan.model);
  const run = runSimulation(markets, portfolio, spend, { recordBalances: true, guardrails });
  const bands = balanceBands(run);
  return {
    lasts: lastsOn(run, 0.9),
    successRate: run.successRate,
    lifetime: ages && lifetimeChance(plan, ages, draws),
    successSpend: guardrails || !hasPathFormula(markets)
      ? searchSpendForSuccess(markets, portfolio, SUCCESS_TARGET, guardrails)
      : spendForSuccess(sustainableSpends(markets, portfolio).sort(), SUCCESS_TARGET),
    left: { nominal: bands.nominal.p50[years], real: bands.real.p50[years] }
  };
}

const percent = (key: "rate" | "volatility" | "inflation") => ({ values }: OddsPlan) => formatInput(key, values[key]);
const money = (key: "portfolio" | "spend") => ({ values }: OddsPlan) => currency(values[key]);
const list = (parts: readonly string[]) => parts.map(capitalize).join("; ") || "None";
const flows = (items: readonly MonthlyFlow[], describe: (item: MonthlyFlow, age: number | null) => string, age: number | null) =>
  list(items.filter(({ monthly }) => monthly > 0).map(item => describe(item, age) + (item.rises ? "" : ", not rising with inflation")));

/** Everything that sets a plan's odds, as it reads in a table. */
const SETUP: readonly { label: string; read: (plan: OddsPlan) => string }[] = [
  { label: "Starting portfolio", read: money("portfolio") },
  { label: "Monthly spend", read: money("spend") },
  {
    label: "Time horizon",
    read: ({ values: { years }, ages }) => (ages ? `${years} years, to ${ages.you + years}` : `${years} years`)
  },
  { label: "Your age", read: ({ ages }) => (ages ? String(ages.you) : "Not set") },
  { label: "Partner’s age", read: ({ ages }) => (ages && ages.partner !== null ? String(ages.partner) : "Not set") },
  { label: "Market return", read: percent("rate") },
  { label: "Volatility", read: percent("volatility") },
  { label: "Inflation", read: percent("inflation") },
  { label: "Market scenario", read: ({ scenario }) => scenarios.find(({ key }) => key === scenario)?.shortLabel ?? scenario },
  { label: "Market model", read: ({ model }) => modelDefinition(model).label },
  { label: "Spending rule", read: ({ flexible, maxCut }) => (flexible ? `Guardrails, cuts up to ${maxCut}%` : "Fixed") },
  { label: "Income", read: ({ extras, ages }) => flows(extras.incomes, describePay, ages?.you ?? null) },
  { label: "Regular costs", read: ({ extras, ages }) => flows(extras.bills, describeBill, ages?.you ?? null) },
  { label: "Later spending", read: ({ extras, ages }) => list(extras.change ? [describeChange(extras.change, ages?.you ?? null)] : []) },
  {
    label: "One-off costs",
    read: ({ extras, ages }) => list(extras.costs.filter(({ amount }) => amount > 0).map(cost => describeCost(cost, ages?.you ?? null)))
  },
  { label: "Tax rate", read: ({ extras }) => `${extras.tax}%` },
  { label: "Annual fee", read: ({ extras }) => `${extras.fee}%` }
];

/** What sets these plans apart, with one row for each input they don't share. */
export const differences = (plans: readonly OddsPlan[]): { label: string; values: string[] }[] =>
  SETUP.map(({ label, read }) => ({ label, values: plans.map(read) })).filter(({ values }) => new Set(values).size > 1);
