/** A month count as a short duration: "10 yrs 4 mo", "11 mo", "30 yrs". */
export function formatSpan(totalMonths: number): string {
  const months = Math.max(0, Math.round(totalMonths));
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yr${years === 1 ? "" : "s"}`);
  if (rest > 0 || years === 0) parts.push(`${rest} mo`);
  return parts.join(" ");
}

/** Whether money outlasts every year there's a result for, so there's no telling how much longer it would go on. */
export const outlastsAll = (fundedMonths: number, shownYears: number): boolean => fundedMonths >= shownYears * 12;

/** How long money lasts, as shown in tables: "10 yrs 4 mo", or "80+ yrs" when it outlasts all the years there are. */
export function formatLasts(fundedMonths: number, shownYears: number): string {
  return outlastsAll(fundedMonths, shownYears) ? `${shownYears}+ yrs` : formatSpan(fundedMonths);
}

/** "1 year", "9 years". */
export const countYears = (count: number) => `${count} year${count === 1 ? "" : "s"}`;

/** "1 run", "2,404 runs". */
export const countOf = (count: number, thing: string) => `${count.toLocaleString("en-US")} ${thing}${count === 1 ? "" : "s"}`;

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const uncapitalize = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** When a plan year is, in a sentence: "in year 4", or "at 63" for someone who's 60 in year 1. */
export const inYear = (year: number, age: number | null): string => (age === null ? `in year ${year}` : `at ${age + year - 1}`);

/** "from year 8", or "from age 67". */
export const fromYear = (year: number, age: number | null): string =>
  age === null ? `from year ${year}` : `from age ${age + year - 1}`;

/** "in years 1–5", or "from age 60 to 65": with ages, a stretch ends at the birthday that closes its last year. */
export const duringYears = (from: number, to: number, age: number | null): string =>
  age === null ? `in years ${from}–${to}` : `from age ${age + from - 1} to ${age + to}`;

/** How far money lasts, to follow "lasts": "24 yrs 9 mo" or "80+ yrs", or with an age "to 84" or "to 120+". */
export function lastsUntil(fundedMonths: number, shownYears: number, age: number | null): string {
  if (age === null) return formatLasts(fundedMonths, shownYears);
  return outlastsAll(fundedMonths, shownYears) ? `to ${age + shownYears}+` : `to ${age + Math.floor(fundedMonths / 12)}`;
}

/** A success rate (0–1) as a whole percentage that never rounds to a certainty: "84%", ">99%", "<1%". */
export function formatSuccess(rate: number): string {
  if (rate >= 1) return "100%";
  if (rate <= 0) return "0%";
  const percent = Math.round(rate * 100);
  if (percent >= 100) return ">99%";
  if (percent <= 0) return "<1%";
  return `${percent}%`;
}

/** A withdrawal rate: "4.80%". It can be endless, when one-off costs use the savings up before they're first needed. */
export function formatRate(rate: number): string {
  return Number.isFinite(rate) ? `${rate.toFixed(2)}%` : "over 100%";
}

export type Tone = "good" | "warn" | "crit";

/**
 * How risky a success rate reads, judged on the whole percentage `formatSuccess` shows so the colour always
 * agrees with the number: 90% or more is low risk, 75–89% some risk, below 75% high risk.
 */
export function successVerdict(rate: number): { tone: Tone; label: string } {
  const percent = rate * 100;
  if (percent >= 90) return { tone: "good", label: "Low risk" };
  if (percent >= 75) return { tone: "warn", label: "Some risk" };
  return { tone: "crit", label: "High risk" };
}

// Odds just below a supported target must never round up to it. Use a
// decimal, rounded down: 4,499 of 5,000 show as 89.9%, not 90.0%.
const roundsUpToTarget = (rate: number,target:number) => {
  const rounded=Math.round(rate*100);
  return rate < rounded/100 && (rounded===Math.round(target*100) || [80,85,90,95,99].includes(rounded));
};

export function formatTargetRate(rate: number,target=0.9): string {
  return roundsUpToTarget(rate,target)
    ? `${(Math.floor(rate * 1000+1e-9) / 10).toFixed(1)}%`
    : formatSuccess(rate);
}

export function targetVerdict(rate: number,target=0.9): { tone: Tone; label: string } {
  if(rate >= target) return {tone:"good",label:"Meets target"};
  return { tone: rate<0.75 ? "crit":"warn", label:"Below target" };
}

/** Spending above this share of the max sustainable spend leaves little room for a bad year. */
const NEAR_LIMIT = 0.9;

interface SpendPosition {
  reserve?:number;
  target?:number;
  /** Share of simulated markets that last the whole horizon, from 0 to 1. */
  successRate: number;
  /** The first year of withdrawals as a percentage of the savings, or 0 when income covers the spending. */
  withdrawalRate: number;
  spend: number;
  maxSustainableSpend: number;
  horizonYears: number;
  /** What the max assumes, ready to follow it: " in the Early crash scenario with guardrails", or "". */
  context: string;
}

/**
 * The note under the withdrawal rate: where the spending sits against the rules and the limit, then how
 * often it lasts. The simulations alone set the tone, so the note can't disagree with the risk verdict.
 */
export function spendGuidance(position: SpendPosition): { tone: Tone; text: string } {
  const { successRate, withdrawalRate, spend, maxSustainableSpend, horizonYears, context } = position;
  const { tone } = targetVerdict(successRate,position.target);

  let place = "At or below the 3% rule.";
  // Compare dollars, not rounded rates: even $1 over the max runs out before the horizon.
  if (spend > maxSustainableSpend) place = `Above the max sustainable rate${context}.`;
  else if (withdrawalRate === 0) place = "Your income covers all of it.";
  else if (withdrawalRate > 4.05) place = "Above the 4% rule.";
  else if (spend > NEAR_LIMIT * maxSustainableSpend) place = `Close to the max sustainable rate${context}.`;
  else if (withdrawalRate > 3.05) place = "Within the 4% rule.";

  const margin = {
    good: "a wide margin of safety",
    warn: "so be ready to trim spending after bad years",
    crit: "too few to rely on"
  }[tone];
  return { tone, text: `${place} ${position.reserve?'Meets both goals over':'Lasts all'} ${horizonYears} years in ${formatTargetRate(successRate)} of simulated markets, ${margin}.` };
}

/** A signed percentage with a true minus sign: "+4.9%", "−1.2%". */
export function signedPercent(value: number, digits = 1): string {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}%`;
}
