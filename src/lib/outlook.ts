import type { Extras } from "./extras";
import { formatTargetRate, targetVerdict } from "./format";
import { inputConfig, type ScenarioKey } from "./projection";
import { SUCCESS_TARGET } from "./simulation";

export const scenarioNames: Record<ScenarioKey, string> = {
  steady: "Base plan",
  early_bear: "Early crash",
  stagflation: "Stagflation",
  lost_decade: "5 flat years"
};

export function describeOutlook(rate: number, years: number, age: number | null, scenario: ScenarioKey) {
  const reached = rate >= SUCCESS_TARGET;
  const endAge = age === null ? null : age + years;
  const horizon = endAge === null ? `${years} years` : `to age ${endAge}`;
  const status = !reached ? "Below" : Math.round(rate * 100) === 90 ? "Meets" : "Above";
  const { tone } = targetVerdict(rate);
  return { horizon, endAge, reached, status, tone, percent: formatTargetRate(rate), scenario: scenarioNames[scenario] } as const;
}

export type OutlookSummary = ReturnType<typeof describeOutlook>;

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
  if (!events.length) return null;
  const offset = Math.min(...events.map(event => event.offset));
  return { offset, labels: events.filter(event => event.offset === offset).map(event => event.label) };
}
