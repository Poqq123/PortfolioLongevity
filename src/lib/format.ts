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

/** A success rate (0–1) as a whole percentage that never rounds to a certainty: "84%", ">99%", "<1%". */
export function formatSuccess(rate: number): string {
  if (rate >= 1) return "100%";
  if (rate <= 0) return "0%";
  const percent = Math.round(rate * 100);
  if (percent >= 100) return ">99%";
  if (percent <= 0) return "<1%";
  return `${percent}%`;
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

/** A signed percentage with a true minus sign: "+4.9%", "−1.2%". */
export function signedPercent(value: number, digits = 1): string {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}%`;
}
