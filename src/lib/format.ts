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

export function isFullHorizon(fundedMonths: number, horizonYears: number): boolean {
  return fundedMonths >= horizonYears * 12;
}

/** How long a strategy lasts, as shown in tables: "60+ yrs" (the whole horizon) or "10 yrs 4 mo". */
export function formatLasts(fundedMonths: number, horizonYears: number): string {
  return isFullHorizon(fundedMonths, horizonYears) ? `${horizonYears}+ yrs` : formatSpan(fundedMonths);
}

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

/** How far money lasts, to follow "lasts": "24 yrs 9 mo" or "35+ yrs", or with an age "to 84" or "to 95+". */
export function lastsUntil(fundedMonths: number, horizonYears: number, age: number | null): string {
  if (age === null) return formatLasts(fundedMonths, horizonYears);
  return isFullHorizon(fundedMonths, horizonYears) ? `to ${age + horizonYears}+` : `to ${age + Math.floor(fundedMonths / 12)}`;
}

/** The answer in one sentence: "Your money lasts to 92 and beyond", or without an age "Your money lasts about 24 years". */
export function headline(fundedMonths: number, horizonYears: number, age: number | null): string {
  const full = isFullHorizon(fundedMonths, horizonYears);
  const years = full ? horizonYears : Math.floor(fundedMonths / 12);
  if (fundedMonths <= 0) return "Your money runs out right away";
  if (years === 0) return `Your money lasts about ${fundedMonths} ${fundedMonths === 1 ? "month" : "months"}`;
  if (age !== null) return full ? `Your money lasts to ${age + years} and beyond` : `Your money lasts to about ${age + years}`;
  return full ? `Your money lasts ${years} years and beyond` : `Your money lasts about ${years} ${years === 1 ? "year" : "years"}`;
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
  const percent = Math.round(rate * 100);
  if (percent >= 90) return { tone: "good", label: "Low risk" };
  if (percent >= 75) return { tone: "warn", label: "Some risk" };
  return { tone: "crit", label: "High risk" };
}

// Duration uses rounded odds. The spending target requires a full 900 successes per 1,000.
const roundsUpToTarget = (rate: number) => rate < 0.9 && Math.round(rate * 100) === 90;

export function formatTargetRate(rate: number): string {
  return roundsUpToTarget(rate)
    ? `${(rate * 100).toFixed(1)}%`
    : formatSuccess(rate);
}

export function targetVerdict(rate: number): { tone: Tone; label: string } {
  return roundsUpToTarget(rate) ? { tone: "warn", label: "Below target" } : successVerdict(rate);
}

/** Spending above this share of the max sustainable spend leaves little room for a bad year. */
const NEAR_LIMIT = 0.9;

interface SpendPosition {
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
  const { tone } = targetVerdict(successRate);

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
  return { tone, text: `${place} Lasts all ${horizonYears} years in ${formatTargetRate(successRate)} of simulated markets, ${margin}.` };
}

/** A signed percentage with a true minus sign: "+4.9%", "−1.2%". */
export function signedPercent(value: number, digits = 1): string {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}%`;
}
