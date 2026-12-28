import { resizeAccounts } from "./accounts";
import { ageInput } from "./ages";
import { clampWhole, costInput, monthlyInput, shiftYears, type MonthlyFlow } from "./extras";
import { outcomeOf, type Outcome } from "./outcome";
import { clampInput, inputConfig } from "./projection";
import { balancesAt, percentile, runSimulation, simulateMarkets, type NormalDraws } from "./simulation";
import type { PlanSettings } from "./storage";

/** What someone has and spends today, this many whole years into a plan, in the dollars they have and spend now. */
export interface Checkup {
  years: number;
  balance: number;
  spend: number;
}

/** The balances a check takes: smaller and larger than a plan can start with, since savings can shrink or grow past it. */
export const balanceInput = { min: 1_000, max: 100_000_000, low: "$1,000", high: "$100M" } as const;

const YEAR = 365.25 * 24 * 60 * 60 * 1000;
/** A yearly check done up to a month early still counts as a year. */
const EARLY = 1 / 12;

/** Whole years between two moments, in milliseconds. None when a plan has no date. */
export const yearsSince = (then: number, now: number): number =>
  then > 0 ? Math.max(0, Math.floor((now - then) / YEAR + EARLY)) : 0;

/** The furthest into a plan it can be checked: there has to be a year left, and an age the plan can start from. */
export const mostYears = ({ values, ages }: Pick<PlanSettings, "values" | "ages">): number =>
  Math.max(0, Math.min(values.years - 1, ages ? ageInput.max - ages.you : Number.POSITIVE_INFINITY));

/** What prices have done by then if inflation has gone as planned. */
const priceAfter = (inflation: number, years: number) => (1 + inflation / 100) ** years;

/** What the plan has someone spending a month by then: raised with its inflation, with any later change that has begun. */
export function plannedSpend({ values, extras: { change } }: Pick<PlanSettings, "values" | "extras">, years: number): number {
  const changed = change && change.from <= years + 1 ? 1 + change.percent / 100 : 1;
  return Math.round(values.spend * priceAfter(values.inflation, years) * changed);
}

/**
 * What's left of a plan, as a plan that starts today with what someone has and spends now. Income and costs that rise
 * with inflation are raised by the plan's, and everything keeps its date. A stress scenario is left out: it tries a bad
 * start, and the start is over.
 */
export function carryForward(plan: PlanSettings, { years, balance, spend }: Checkup): PlanSettings {
  const { values, extras, ages } = plan;
  const price = priceAfter(values.inflation, years);
  const raise = (flow: MonthlyFlow) => (flow.rises ? { ...flow, monthly: clampWhole(flow.monthly * price, monthlyInput) } : flow);
  const raised = {
    ...extras,
    ...(extras.accounts ? {accounts:resizeAccounts(extras.accounts,balance)} : {}),
    ...(extras.reserve ? {reserve:Math.round(extras.reserve*price)} : {}),
    incomes: extras.incomes.map(raise),
    bills: extras.bills.map(raise),
    costs: extras.costs.map(cost => ({ ...cost, amount: clampWhole(cost.amount * price, costInput) }))
  };
  const older = (age: number) => clampWhole(age + years, ageInput);
  return {
    ...plan,
    scenario: "steady",
    values: { ...values, portfolio: balance, spend, years: values.years - years },
    extras: shiftYears(raised, -years).extras,
    ages: ages && { you: older(ages.you), partner: ages.partner === null ? null : older(ages.partner) }
  };
}

export type Position = "ahead" | "on" | "behind";

export interface Track {
  /** Where the balance sits among the plan's simulated markets by then, or null in its first year. */
  expected: { p10: number; p50: number; p90: number; beats: number; position: Position } | null;
  /** The success rate the plan started with, and how what's left of it comes out. */
  before: number;
  now: Outcome;
}

/**
 * Compares a balance with what the plan expected by now, and works out the odds from here. On track is the middle half
 * of the simulated markets.
 */
export function trackPlan(plan: PlanSettings, checkup: Checkup, draws: NormalDraws): Track {
  const { values, extras, flexible, maxCut, model } = plan;
  const { years, balance } = checkup;
  const markets = simulateMarkets(draws, values, "steady", extras, values.years, model);
  const run = runSimulation(markets, values.portfolio, values.spend, { recordBalances: true, guardrails: flexible ? { maxCut } : null });
  return {
    expected: years > 0 ? compare(balancesAt(run, years).sort(), balance) : null,
    before: run.successRate,
    now: outcomeOf(carryForward(plan, checkup), draws)
  };
}

function compare(sorted: Float64Array, balance: number): NonNullable<Track["expected"]> {
  const [p10, p25, p50, p75, p90] = [0.1, 0.25, 0.5, 0.75, 0.9].map(share => percentile(sorted, share));
  // A cent of rounding shouldn't put a plan that went exactly as expected ahead or behind.
  const position = balance < p25 - 1 ? "behind" : balance > p75 + 1 ? "ahead" : "on";
  return { p10, p50, p90, position, beats: sorted.filter(other => other < balance).length / sorted.length };
}

/** Why what's left of a plan can't go on screen as a plan of its own, or null when it can. */
export function whyNotOnScreen({ values }: PlanSettings): string | null {
  for (const key of ["portfolio", "spend"] as const) {
    const { min, max, low, high } = inputConfig(key);
    const what = key === "portfolio" ? "savings" : "monthly spending";
    if (values[key] < min) return `A plan needs at least ${low} of ${what}.`;
    if (values[key] > max) return `A plan takes up to ${high} of ${what}.`;
  }
  return null;
}

/** What's left of a plan as the page can show it, which is for ten years or more. */
export const fitHorizon = (plan: PlanSettings): PlanSettings => ({
  ...plan,
  values: { ...plan.values, years: clampInput("years", plan.values.years) }
});
