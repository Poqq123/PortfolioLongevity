import type { CSSProperties } from "react";
import { CircleAlert, CircleCheck, ShieldCheck, TrendingDown } from "lucide-react";
import { compactMoney, currency, type Basis, type ScenarioDefinition } from "../lib/projection";
import { formatSpan, isFullHorizon } from "../lib/format";

interface StrategySummary {
  monthlySpend: number;
  fundedMonths: number;
  endingBalance: number;
}

interface Props {
  horizonYears: number;
  basis: Basis;
  scenario: ScenarioDefinition;
  /** Funded months under steady returns; null when the steady scenario is already showing. */
  baselineFundedMonths: number | null;
  withdrawalRate: number;
  plan: StrategySummary & {
    fullyFunded: boolean;
    depletionYear: number | null;
    depletionMonthInYear: number | null;
  };
  rule4: StrategySummary;
  rule3: StrategySummary;
}

export function Outlook({
  horizonYears,
  basis,
  scenario,
  baselineFundedMonths,
  withdrawalRate,
  plan,
  rule4,
  rule3
}: Props) {
  const horizonMonths = horizonYears * 12;
  const years = Math.floor(plan.fundedMonths / 12);
  const months = plan.fundedMonths % 12;
  const lostMonths = baselineFundedMonths === null ? 0 : Math.max(0, baselineFundedMonths - plan.fundedMonths);
  const fundedPct = Math.min(100, (plan.fundedMonths / horizonMonths) * 100);
  const lostPct = Math.min(100 - fundedPct, (lostMonths / horizonMonths) * 100);
  const dollars = basis === "real" ? "today’s dollars" : "future dollars";
  const lasts = (strategy: StrategySummary) =>
    isFullHorizon(strategy.fundedMonths, horizonYears) ? `the full ${horizonYears} years` : formatSpan(strategy.fundedMonths);

  const StatusIcon = plan.fullyFunded ? CircleCheck : CircleAlert;
  const status = plan.fullyFunded
    ? "Fully funded"
    : `Runs out in year ${plan.depletionYear ?? years + 1}${plan.depletionMonthInYear ? `, month ${plan.depletionMonthInYear}` : ""}`;

  const spendPhrase = `At ${currency(plan.monthlySpend)}/mo (${withdrawalRate.toFixed(2)}% a year)`;
  const summary = plan.fullyFunded
    ? `${spendPhrase}, your portfolio covers all ${horizonYears} years and ends with ${compactMoney(plan.endingBalance)} in ${dollars}. The 4% rule would finish with ${compactMoney(rule4.endingBalance)}, the 3% rule with ${compactMoney(rule3.endingBalance)}.`
    : `${spendPhrase}, the money runs out ${formatSpan(horizonMonths - plan.fundedMonths)} before your ${horizonYears}-year horizon. The 4% rule (${currency(Math.round(rule4.monthlySpend))}/mo) lasts ${lasts(rule4)}; the 3% rule (${currency(Math.round(rule3.monthlySpend))}/mo) lasts ${lasts(rule3)}.`;

  const scenarioActive = scenario.key !== "steady";
  const impact = !scenarioActive
    ? null
    : lostMonths > 0
      ? { tone: "crit", Icon: TrendingDown, text: `${scenario.shortLabel} costs ${formatSpan(lostMonths)}` }
      : plan.fullyFunded
        ? { tone: "good", Icon: ShieldCheck, text: "Survives this scenario" }
        : null;

  return (
    <section
      className="outlook"
      aria-labelledby="outlook-title"
      style={{ "--outlook-image": `url("${import.meta.env.BASE_URL}alpine-engraving.jpg")` } as CSSProperties}
    >
      <div className="outlook-body">
        <div className="outlook-head">
          <h2 id="outlook-title" className="outlook-eyebrow">Your money lasts</h2>
          <div className="hero-chips">
            <span className={`hero-chip ${plan.fullyFunded ? "is-good" : "is-crit"}`}>
              <StatusIcon size={14} aria-hidden="true" />
              {status}
            </span>
            {impact && (
              <span className={`hero-chip is-${impact.tone}`}>
                <impact.Icon size={14} aria-hidden="true" />
                {impact.text}
              </span>
            )}
          </div>
        </div>

        <p className="longevity" aria-live="polite" aria-atomic="true">
          {years > 0 && (
            <>
              <b className="figure">
                {years}
                {plan.fullyFunded && <span className="plus">+</span>}
              </b>
              <span className="unit">{years === 1 ? "year" : "years"}</span>
            </>
          )}
          {(months > 0 || years === 0) && (
            <>
              <b className="figure">{months}</b>
              <span className="unit">{months === 1 ? "month" : "months"}</span>
            </>
          )}
        </p>

        <div className={plan.fullyFunded ? "runway" : "runway is-short"} aria-hidden="true">
          <div className="runway-track">
            <span className="runway-fill" style={{ width: `${fundedPct}%` }} />
            {lostPct > 0 && <span className="runway-lost" style={{ left: `${fundedPct}%`, width: `${lostPct}%` }} />}
          </div>
          <div className="runway-scale">
            <span>Today</span>
            <span>{horizonYears}-year horizon</span>
          </div>
        </div>

        <p className="outlook-summary">{summary}</p>
      </div>
    </section>
  );
}
