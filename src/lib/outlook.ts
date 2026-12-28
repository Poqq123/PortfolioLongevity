import type { Extras } from "./extras";
import { countYears, formatSpan, formatTargetRate, outlastsAll, targetVerdict } from "./format";
import { inputConfig, type ScenarioKey } from "./projection";
import { SUCCESS_TARGET } from "./simulation";

export const scenarioNames: Record<ScenarioKey, string> = {
  steady: "Base plan",
  early_bear: "Early crash",
  stagflation: "Stagflation",
  lost_decade: "5 flat years"
};

export function describeOutlook(rate: number, years: number, age: number | null, scenario: ScenarioKey, target = SUCCESS_TARGET) {
  const reached = rate >= target;
  const endAge = age === null ? null : age + years;
  const horizon = endAge === null ? `${years} years` : `to age ${endAge}`;
  const status = !reached ? "Below" : Math.round(rate * 100) === Math.round(target*100) ? "Meets" : "Above";
  const { tone } = targetVerdict(rate,target);
  return { horizon, endAge, reached, status, tone, percent: formatTargetRate(rate,target), scenario: scenarioNames[scenario] } as const;
}

export type OutlookSummary = ReturnType<typeof describeOutlook>;

/**
 * How long savings last, to follow "savings last", and how that compares with the plan, to follow a comma: "to age 104"
 * and "9 years past the end of your plan". Ages count whole birthdays on both sides, so the difference adds up.
 */
export function describeDuration(
  fundedMonths: number,
  { years, shown, age }: { years: number; shown: number; age: number | null }
): { lasts: string; beside: string } {
  const outlasts = outlastsAll(fundedMonths, shown);
  const months = outlasts ? shown * 12 : fundedMonths;
  const reached = Math.floor(months / 12);
  const apart = age === null ? months - years * 12 : (reached - years) * 12;
  const gap = age === null ? formatSpan(Math.abs(apart)) : countYears(Math.abs(apart) / 12);
  const lasts = months < 1 ? "less than a month" : age === null || reached === 0 ? formatSpan(months) : `to age ${age + reached}`;
  return {
    lasts: !outlasts ? lasts : age === null ? `${shown} years or more` : `${lasts} or beyond`,
    beside: apart > 0
      ? `${outlasts ? "at least " : ""}${gap} past the end of your plan`
      : apart < 0 ? `${gap} short of your plan` : "all the way through your plan"
  };
}

export function spendLimitNote(amount: number): string | null {
  const { min, max, low, high } = inputConfig("spend");
  if (amount < min) return `Below the ${low}/mo minimum`;
  if (amount > max) return `Above the ${high}/mo maximum`;
  return null;
}

export interface ChartEvent {
  /** Number of complete plan years before the event. */
  offset: number;
  labels: string[];
}

/** Mark the first future change. A flow through year 4 stops at the start of year 5. */
export function firstChartEvent(extras: Extras, years: number): ChartEvent | null {
  return chartEvents(extras,years)[0]??null;
}
export function chartEvents(extras:Extras,years:number):ChartEvent[]{
  const events: { offset: number; label: string }[] = [];
  const add = (offset: number, label: string) => {
    if (offset > 0 && offset < years) events.push({ offset, label });
  };
  for (const [flows, kind] of [[extras.incomes, "Income"], [extras.bills, "Regular cost"]] as const) {
    for (const item of flows) {
      if (!item.monthly) continue;
      add(item.from - 1, `${item.name || kind} starts`);
      if (item.to !== null) add(item.to, `${item.name || kind} ends`);
    }
  }
  for (const cost of extras.costs) {
    if (cost.amount) add(cost.year - 1, cost.name || "One-time cost");
  }
  if (extras.change?.percent) add(extras.change.from - 1, "Spending changes");
  return Array.from(new Set(events.map(e=>e.offset))).sort((a,b)=>a-b).map(offset=>({offset,labels:events.filter(e=>e.offset===offset).map(e=>e.label)}));
}
