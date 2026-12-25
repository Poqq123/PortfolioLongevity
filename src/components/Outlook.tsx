import type { CSSProperties } from "react";
import { Dices, ShieldCheck, TrendingDown } from "lucide-react";
import { compactMoney, currency, type Basis, type FirstWithdrawal, type ScenarioDefinition } from "../lib/projection";
import { formatLasts, formatRate, formatSpan, formatSuccess, isFullHorizon, successVerdict } from "../lib/format";
import { toneIcon } from "./toneIcon";

/** How a strategy does on the scenario's single fixed path through the markets. */
interface StrategySummary {
  monthlySpend: number;
  fundedMonths: number;
  endingBalance: number;
}

interface SimulationSummary {
  /** Share of simulated markets that last the whole horizon, from 0 to 1. */
  successRate: number;
  paths: number;
  volatility: number;
  /** The longest the money lasts in at least 9 in 10, 3 in 4 and half of the simulated markets, in months. */
  lasts: { most: number; many: number; half: number };
  /** `lasts.most` in the same markets without the stress scenario, or null when there isn't one. */
  lastsUnstressed: number | null;
}

interface GuardrailSummary {
  /** The deepest cut allowed, in percent. */
  maxCut: number;
  /** Share of simulated markets in which the guardrails ever trim spending, and in which they cut it to the floor. */
  trimmed: number;
  atFloor: number;
}

interface Props {
  horizonYears: number;
  basis: Basis;
  scenario: ScenarioDefinition;
  /** When the plan first draws on the savings, or null when income covers all of its spending. */
  withdrawal: FirstWithdrawal | null;
  /** The optional parts of the plan that are on, as short phrases. */
  extras: string[];
  /** Whether spending changes partway through, so the guardrails' floor isn't one amount. */
  changesLater: boolean;
  /** What income pays if the savings run out, and the spending it goes towards, a month. Null when they last or there's none. */
  incomeAfter: { covers: number; spending: number } | null;
  plan: StrategySummary & { fullyFunded: boolean };
  rule4: StrategySummary;
  rule3: StrategySummary;
  /** Null when spending is fixed. */
  guardrails: GuardrailSummary | null;
  simulation: SimulationSummary;
  /** Draws a fresh set of simulated markets. */
  onRedraw: () => void;
}

const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });

export function Outlook({
  horizonYears,
  basis,
  scenario,
  withdrawal,
  extras,
  changesLater,
  incomeAfter,
  plan,
  rule4,
  rule3,
  guardrails,
  simulation,
  onRedraw
}: Props) {
  const horizonMonths = horizonYears * 12;
  // The headline is the longest the money lasts in 9 of 10 simulated markets, so it's the whole horizon exactly when
  // the plan reads as low risk. The steady (or stress-scenario) projection has no bad years beyond the scenario's own,
  // so it only appears in the summary.
  const { most, many, half } = simulation.lasts;
  const lastsAll = isFullHorizon(most, horizonYears);
  const years = Math.floor(most / 12);
  const months = most % 12;
  const lostMonths = simulation.lastsUnstressed === null ? 0 : Math.max(0, simulation.lastsUnstressed - most);
  const dollars = basis === "real" ? "today’s dollars" : "future dollars";
  const lasts = (strategy: StrategySummary) =>
    isFullHorizon(strategy.fundedMonths, horizonYears) ? `the full ${horizonYears} years` : formatSpan(strategy.fundedMonths);

  const verdict = successVerdict(simulation.successRate);
  const VerdictIcon = toneIcon[verdict.tone];
  const paths = simulation.paths.toLocaleString("en-US");

  const scenarioActive = scenario.key !== "steady";
  const market = `with ${guardrails ? "guardrails and " : ""}steady returns` +
    (scenarioActive ? ` after the ${scenario.shortLabel.toLowerCase()}` : "");
  const share = withdrawal === null
    ? "all paid by your income"
    : `${formatRate(withdrawal.rate)} ` +
      (withdrawal.year > 1
        ? `of your savings in year ${withdrawal.year}, when you first draw on them`
        : extras.length > 0 ? "of your savings in year 1" : "a year") +
      (withdrawal.hasBills ? ", including regular costs" : "") +
      (withdrawal.leavesOut ? ", leaving out income that stops" : "");
  const spendPhrase = `At ${currency(plan.monthlySpend)}/mo${guardrails ? " to start" : ""} (${share}) ${market}`;
  const summary = plan.fullyFunded
    ? `${spendPhrase}, your portfolio covers all ${horizonYears} years and ends with ${compactMoney(plan.endingBalance)} in ${dollars}. The 4% rule would finish with ${compactMoney(rule4.endingBalance)}, the 3% rule with ${compactMoney(rule3.endingBalance)}.`
    : `${spendPhrase}, the money runs out ${plan.fundedMonths > 0 ? `after ${formatSpan(plan.fundedMonths)}` : "right away"}. The 4% rule (${currency(Math.round(rule4.monthlySpend))}/mo) lasts ${lasts(rule4)}; the 3% rule (${currency(Math.round(rule3.monthlySpend))}/mo) lasts ${lasts(rule3)}.`;

  // What flexibility costs: how often the guardrails trim spending in the simulations, and how often all the way.
  let guardrailNote = "";
  if (guardrails) {
    const floor = changesLater
      ? `${guardrails.maxCut}% below what you’ve planned`
      : `${currency(Math.round(plan.monthlySpend * (1 - guardrails.maxCut / 100)))}/mo in today’s dollars`;
    guardrailNote = guardrails.trimmed === 0
      ? " The guardrails never need to trim your spending in the simulated markets."
      : ` The guardrails trim your spending in ${formatSuccess(guardrails.trimmed)} of the simulated markets` +
        (guardrails.atFloor > 0
          ? ` and cut it to the floor (${floor}) in ${formatSuccess(guardrails.atFloor)}.`
          : `, never down to the floor (${floor}).`);
  }
  const extrasNote = extras.length > 0 ? ` All of this counts ${allOf.format(extras)}.` : "";
  const incomeNote = incomeAfter
    ? incomeAfter.covers >= incomeAfter.spending
      ? " If your savings run out, income covers all of your spending."
      : ` If your savings run out, income still covers ${currency(Math.round(incomeAfter.covers))} of your ${currency(Math.round(incomeAfter.spending))}/mo.`
    : "";

  const impact = !scenarioActive
    ? null
    : lostMonths > 0
      ? {
          tone: "crit",
          Icon: TrendingDown,
          text: `${scenario.shortLabel} costs ${formatSpan(lostMonths)}`,
          title: `Without it, the money lasts ${formatLasts(simulation.lastsUnstressed ?? 0, horizonYears)} in 9 of 10 of the same simulated markets.`
        }
      : lastsAll
        ? { tone: "good", Icon: ShieldCheck, text: "Survives this scenario", title: `Even so, the money lasts all ${horizonYears} years in 9 of 10 simulated markets.` }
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
            <span
              className={`hero-chip is-${verdict.tone}`}
              title={`${formatSuccess(simulation.successRate)} of ${paths} simulated markets last all ${horizonYears} years. 90% or more reads as low risk, 75–89% as some risk, below 75% as high risk.`}
            >
              <VerdictIcon size={14} aria-hidden="true" />
              {verdict.label}
            </span>
            {impact && (
              <span className={`hero-chip is-${impact.tone}`} title={impact.title}>
                <impact.Icon size={14} aria-hidden="true" />
                {impact.text}
              </span>
            )}
          </div>
        </div>

        <div className="outlook-figures">
          <div className="figure-block">
            <p className="longevity" aria-live="polite" aria-atomic="true">
              {years > 0 && (
                <>
                  <b className="figure">
                    {years}
                    {lastsAll && <span className="plus">+</span>}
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
            <p className="figure-caption">
              in at least 9 of 10 simulated markets
              {scenarioActive && `, with the ${scenario.shortLabel.toLowerCase()} scenario`}
              {guardrails && (scenarioActive ? " and guardrails" : ", with guardrails")}
            </p>
          </div>

          <div className="figure-block">
            <p className="odds" aria-live="polite" aria-atomic="true">
              <b className="odds-figure">{formatSuccess(simulation.successRate)}</b>
              <span className="odds-label">of simulations last the full {horizonYears} years</span>
            </p>
            <p className="figure-caption">
              <span>
                {paths} random markets · {simulation.volatility.toFixed(1)}% volatility
              </span>
              <button
                type="button"
                className="hero-btn"
                onClick={onRedraw}
                title={`Simulate ${paths} new random markets`}
              >
                <Dices size={14} aria-hidden="true" />
                New draw
              </button>
            </p>
          </div>
        </div>

        <div className="runway">
          <div className="runway-track" aria-hidden="true">
            {[["half", half], ["many", many], ["most", most]].map(([key, lasting]) => (
              <span key={key} className={`runway-fill odds-${key}`} style={{ width: `${(Number(lasting) / horizonMonths) * 100}%` }} />
            ))}
          </div>
          <div className="runway-scale" aria-hidden="true">
            <span>Today</span>
            <span>{horizonYears}-year horizon</span>
          </div>
          {!lastsAll && (
            <ul className="runway-odds" aria-label="How long the money lasts in the simulated markets">
              <li><i className="odds-most" aria-hidden="true" />9 in 10 last <b>{formatLasts(most, horizonYears)}</b></li>
              <li><i className="odds-many" aria-hidden="true" />3 in 4 last <b>{formatLasts(many, horizonYears)}</b></li>
              <li><i className="odds-half" aria-hidden="true" />Half last <b>{formatLasts(half, horizonYears)}</b></li>
            </ul>
          )}
        </div>

        <p className="outlook-summary">{summary}{incomeNote}{guardrailNote}{extrasNote}</p>
      </div>
    </section>
  );
}
