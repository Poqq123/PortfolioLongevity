import { resizeAccounts } from "./accounts";
import { targetOf } from "./extras";
import { buildCashFlow, drawFor } from "./cashflow";
import { describeYears, MAX_INCOMES, monthlyInput, type Extras, type Income } from "./extras";
import { currency, inputConfig, maxCutInput, type Guardrails } from "./projection";
import {
  pathLasts,
  runSimulation,
  searchPortfolioForSuccess,
  searchSpendForSuccess,
  simulateMarkets,

  targetCheck,
  type NormalDraws,
  type SimulatedMarkets
} from "./simulation";
import type { OddsPlan } from "./storage";

/** One kind of change that could get a plan to 90% (`targetOf(plan.extras)`), by itself. */
export interface Way {
  key: "spend" | "savings" | "work" | "cuts";
  name: string;
  /** What the change means for the plan, or how far it was tried when it's never enough. */
  note: string;
  /** The smallest change of this kind that gets there, or null when none does. */
  change: {
    /** In a few words: "$5,705/mo". */
    figure: string;
    plan: OddsPlan;
    /** The changed plan's success rate, from 0 to 1. */
    successRate: number;
  } | null;
}

/** Savings are found to the nearest thousand dollars, rounded up. */
const SAVINGS_STEP = 1_000;
/** How long someone might go on working: to this age, or without an age in the plan, for this many more years. */
const LAST_WORKING_AGE = 75;
const MOST_WORKING_YEARS = 20;

const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });

/**
 * The ways to get a plan that falls short to 90%, each worked out by itself in the same simulated markets. A way
 * that doesn't apply is left out, such as working longer when income already covers the spending.
 */
export function findWays(plan: OddsPlan, draws: NormalDraws): Way[] {
  const markets = simulateMarkets(draws, plan.values, plan.scenario, plan.extras, plan.values.years, plan.model);
  const guardrails = plan.flexible ? { maxCut: plan.maxCut } : null;
  return [
    spendLess(plan, markets, guardrails),
    saveMore(plan, markets, guardrails),
    workLonger(plan, markets, guardrails),
    cutBack(plan, markets)
  ].filter(way => way !== null).map(way=>{
    if(!way.change)return way;
    const next=way.change.plan;
    const verified=simulateMarkets(draws,next.values,next.scenario,next.extras,next.values.years,next.model);
    const rate=successOf(verified,next,next.flexible?{maxCut:next.maxCut}:null);
    return rate>=targetOf(next.extras)?{...way,change:{...way.change,successRate:rate}}:{...way,change:null,note:"No verified change found."};
  });
}

function successOf(markets: SimulatedMarkets, { values }: OddsPlan, guardrails: Guardrails | null): number {
  return runSimulation(markets, values.portfolio, values.spend, { guardrails }).successRate;
}

const notEnough = (even: string) => `Not enough by itself, even ${even}.`;
const countYears = (count: number, more = true) => `${count}${more ? " more" : ""} year${count === 1 ? "" : "s"}`;

function spendLess(plan: OddsPlan, markets: SimulatedMarkets, guardrails: Guardrails | null): Way {
  const { portfolio, spend } = plan.values;
  const { min } = inputConfig("spend");
  const way = { key: "spend", name: "Spend less" } as const;
  const enough = searchSpendForSuccess(markets, portfolio, targetOf(plan.extras), guardrails, spend);
  if (enough < min) return { ...way, note: notEnough(`at ${currency(min)}/mo`), change: null };
  const changed = { ...plan, values: { ...plan.values, spend: enough } };
  return {
    ...way,
    note: `${currency(spend - enough)} a month less${guardrails ? " to start" : ""}`,
    change: { figure: `${currency(enough)}/mo`, plan: changed, successRate: successOf(markets, changed, guardrails) }
  };
}

function saveMore(plan: OddsPlan, markets: SimulatedMarkets, guardrails: Guardrails | null): Way | null {
  const { portfolio, spend } = plan.values;
  const { max, high } = inputConfig("portfolio");
  if (portfolio >= max) return null;
  const way = { key: "savings", name: "Start with more savings" } as const;
  const enough = searchPortfolioForSuccess(markets, spend, targetOf(plan.extras), guardrails, { above: portfolio, most: max, step: SAVINGS_STEP });
  if (enough === null) return { ...way, note: notEnough(`with ${high}`), change: null };
  const accounts=plan.extras.accounts;
  const changed = { ...plan, values: { ...plan.values, portfolio: enough },
    extras: accounts ? {...plan.extras,accounts:resizeAccounts(accounts,enough)} : plan.extras };
  return {
    ...way,
    note: `${currency(enough - portfolio)} more than now`,
    change: { figure: currency(enough), plan: changed, successRate: successOf(markets, changed, guardrails) }
  };
}

/** More years of pay than a plan has now. */
interface MorePay {
  /** The first of the extra years. */
  first: number;
  /** Whether it's paid on top of income the plan already has then, so its years aren't all more years of work. */
  onTop: boolean;
  /** The plan's income, and what's new about it, when they go on to the end of a given year. */
  incomes: (last: number) => Income[];
  note: (last: number) => string;
}

/** Pay that a plan already has carries on: the largest explicitly eligible wage, with opted-in wages that stop in the same year. */
function payCarriesOn({ values, extras, ages }: OddsPlan): MorePay | null {
  const ending = extras.incomes.filter(({ monthly, to, wage }) => wage === "extend" && monthly > 0 && to !== null && to < values.years);
  if (ending.length === 0) return null;
  const stop = ending.reduce((largest, income) => (income.monthly > largest.monthly ? income : largest)).to ?? 0;
  const pay = ending.filter(({ to }) => to === stop);
  const names = allOf.format(pay.map(({ name, monthly }) => name || `${currency(monthly)}/mo`));
  return {
    first: stop + 1,
    onTop: false,
    incomes: last => extras.incomes.map(income => (pay.includes(income) ? { ...income, to: last } : income)),
    note: last => (ages ? `${names} until you’re ${ages.you + last}, not ${ages.you + stop}` : `${names} until year ${last}, not year ${stop}`)
  };
}

/** New pay from the first year the savings have to help with the spending, covering what they'd have paid that year. */
function newPay({ values: { spend, years }, extras, ages }: OddsPlan, { flow, priceLevel }: SimulatedMarkets): MorePay | null {
  if (extras.incomes.length >= MAX_INCOMES) return null;
  for (let first = 1; first <= years; first++) {
    const price = priceLevel[(first - 1) * 12];
    // What the savings pay in a month of this year, with the tax on it. Pay is taxed the same way, so it has to match.
    const missing = flow
      ? drawFor(spend * price * flow.share[first - 1] + flow.bill[first - 1], flow.income[first - 1], flow.keeps)
      : spend * price;
    // Less than a cent is rounding.
    if (missing < 0.01) continue;
    const monthly = Math.ceil(missing / price - 0.001);
    if (monthly > monthlyInput.max) return null;
    const onTop = flow !== null && flow.income[first - 1] > 0;
    const amount = `${currency(monthly)}/mo${onTop ? " more" : ""}${extras.tax > 0 ? " before tax" : ""}`;
    return {
      first,
      onTop,
      incomes: last => [...extras.incomes, { wage:"extend", name: onTop ? "Extra pay" : "Wages", monthly, from: first, to: last, rises: true }],
      note: last => `Earning ${amount} ${describeYears({ from: first, to: last }, ages?.you ?? null)}`
    };
  }
  return null;
}

/** Keeping up the pay a plan has for longer. Without any, or when that's never enough, earning new pay. */
function workLonger(plan: OddsPlan, markets: SimulatedMarkets, guardrails: Guardrails | null): Way | null {
  const { values: { portfolio, spend, rate, years }, extras, ages } = plan;
  const way = { key: "work", name: "Work longer" } as const;
  const reaches = targetCheck(markets.paths, targetOf(plan.extras));
  let furthest = "";
  for (const pay of [payCarriesOn(plan), newPay(plan, markets)]) {
    if (!pay) continue;
    const { first, onTop } = pay;
    // Someone has to have years left to live on the savings.
    const last = Math.min(years - 1, ages ? LAST_WORKING_AGE - ages.you : first - 1 + MOST_WORKING_YEARS);
    for (let to = first; to <= last; to++) {
      const longer: Extras = { ...extras, incomes: pay.incomes(to) };
      const working = { ...markets, flow: buildCashFlow(longer, rate, markets.priceLevel, years) };
      if (!reaches(pathLasts(working, portfolio, spend, guardrails))) continue;
      const changed = { ...plan, extras: longer };
      return {
        ...way,
        note: pay.note(to),
        change: { figure: countYears(to - first + 1, !onTop), plan: changed, successRate: successOf(working, changed, guardrails) }
      };
    }
    if (last >= first) furthest = ages ? `until you’re ${ages.you + last}` : `with ${countYears(last - first + 1)}`;
  }
  return furthest ? { ...way, note: notEnough(furthest), change: null } : null;
}

/** Guardrails that cut spending no deeper than it takes, or deeper than they do now. */
function cutBack(plan: OddsPlan, markets: SimulatedMarkets): Way | null {
  const { values: { portfolio, spend }, extras, flexible, maxCut } = plan;
  const { min, max, step } = maxCutInput;
  const from = flexible ? maxCut + step : min;
  if (from > max) return null;
  const way = { key: "cuts", name: flexible ? "Cut back further" : "Cut back after bad markets" } as const;
  const reaches = targetCheck(markets.paths, targetOf(plan.extras));
  for (let cut = from; cut <= max; cut += step) {
    const guardrails = { maxCut: cut };
    if (!reaches(pathLasts(markets, portfolio, spend, guardrails))) continue;
    const changed = { ...plan, flexible: true, maxCut: cut };
    return {
      ...way,
      note: extras.change
        ? `Guardrails, never more than ${cut}% below what you’ve planned`
        : `Guardrails, never below ${currency(Math.round(spend * (1 - cut / 100)))}/mo`,
      change: { figure: `Up to ${cut}%`, plan: changed, successRate: successOf(markets, changed, guardrails) }
    };
  }
  return { ...way, note: notEnough(`with cuts of up to ${max}%`), change: null };
}
