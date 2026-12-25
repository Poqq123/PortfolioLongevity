import type { CSSProperties } from "react";
import { ArrowDown } from "lucide-react";
import { currency, shortMoney, type Basis, type ScenarioDefinition, type ScenarioKey } from "../lib/projection";
import { formatSuccess, headline, isFullHorizon, successVerdict } from "../lib/format";
import type { Outcome } from "../lib/outcome";
import { toneIcon } from "./toneIcon";

interface Props {
  outcome: Outcome;
  spend: number;
  horizonYears: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  /** Whether the money has to last for two people. */
  couple: boolean;
  basis: Basis;
  scenario: ScenarioDefinition;
  /** Whether guardrails adjust the spending. */
  flexible: boolean;
  /** What income pays if the savings run out, and the spending it goes towards, a month. Null when they last or there's none. */
  incomeAfter: { covers: number; spending: number } | null;
  /** How many simulated markets the odds come from. */
  paths: number;
  /** Goes to the ways to reach 90%. Null when the plan is already there. */
  onShowWays: (() => void) | null;
}

/** Each stress test in the middle of a sentence. */
const stressNames: Record<ScenarioKey, string | null> = {
  steady: null,
  early_bear: "an early crash",
  stagflation: "early stagflation",
  lost_decade: "5 flat years"
};

/** The answer: how long the money lasts, how sure that is, and the most the plan could spend. */
export function Outlook({ outcome, spend, horizonYears, age, couple, basis, scenario, flexible, incomeAfter, paths, onShowWays }: Props) {
  const { lasts, successRate, lifetime, successSpend, left } = outcome;
  // The headline is the longest the money lasts in 9 of 10 simulated markets, so it's the whole horizon exactly when
  // the plan reads as low risk.
  const lastsAll = isFullHorizon(lasts, horizonYears);
  const verdict = successVerdict(successRate);
  const VerdictIcon = toneIcon[verdict.tone];
  const stress = stressNames[scenario.key];
  const room = successSpend - spend;

  const held = lasts <= 0
    ? "That’s what happens in more than 1 of 10 simulated markets"
    : `${lastsAll ? "That holds" : "It lasts that long"} in at least 9 of 10 simulated markets`;
  const conditions = (stress ? `, ${lastsAll ? "even after" : "with"} ${stress}` : "") + (flexible ? `${stress ? " and" : ","} with guardrails adjusting your spending` : "");
  const incomeNote = incomeAfter
    ? incomeAfter.covers >= incomeAfter.spending
      ? " After that, your income covers all of your spending."
      : ` After that, income still covers ${currency(Math.round(incomeAfter.covers))} of your ${currency(Math.round(incomeAfter.spending))}/mo.`
    : "";

  return (
    <section
      className="outlook"
      aria-labelledby="outlook-title"
      style={{ "--outlook-image": `url("${import.meta.env.BASE_URL}alpine-engraving.jpg")` } as CSSProperties}
    >
      <div className="outlook-head">
        <div aria-live="polite" aria-atomic="true">
          <h2 id="outlook-title">{headline(lasts, horizonYears, age)}</h2>
          <p className="outlook-sub">{held}{conditions}.{incomeNote}</p>
        </div>
        <span
          className={`hero-chip is-${verdict.tone}`}
          title={`90% or more reads as low risk, 75–89% as some risk, below 75% as high risk. Yours is ${formatSuccess(successRate)}.`}
        >
          <VerdictIcon size={14} aria-hidden="true" />
          {verdict.label}
        </span>
      </div>

      <dl className="outlook-figures">
        <div>
          <dt>{age === null ? `Chance of lasting ${horizonYears} years` : `Chance of lasting to ${age + horizonYears}`}</dt>
          <dd>
            <b>{formatSuccess(successRate)}</b>
            <span>of {paths.toLocaleString("en-US")} simulated markets</span>
          </dd>
        </div>
        <div>
          <dt>Most you can {flexible ? "start with" : "spend"}</dt>
          <dd>
            <b>{currency(successSpend)}/mo</b>
            <span>{room === 0 ? "What you spend now" : `${currency(Math.abs(room))} ${room > 0 ? "more" : "less"} than now`}, for a 90% chance</span>
          </dd>
        </div>
        {lifetime === null ? (
          <div>
            <dt>Typically left at the end</dt>
            <dd>
              <b>{shortMoney(left[basis])}</b>
              <span>in {basis === "real" ? "today’s" : "future"} dollars</span>
            </dd>
          </div>
        ) : (
          <div>
            <dt>Chance it outlasts you{couple && " both"}</dt>
            <dd>
              <b>{formatSuccess(lifetime)}</b>
              <span>at average lifespans</span>
            </dd>
          </div>
        )}
      </dl>

      {onShowWays && (
        <button type="button" className="hero-btn" onClick={onShowWays}>
          See ways to reach 90%
          <ArrowDown size={14} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
