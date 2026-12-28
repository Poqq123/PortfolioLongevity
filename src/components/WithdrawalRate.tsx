import type { Assumptions, Benchmarks, ScenarioDefinition } from "../lib/projection";
import type { Extras } from "../lib/extras";
import { capitalize, formatRate, fromYear, signedPercent, spendGuidance } from "../lib/format";
import { toneIcon } from "./toneIcon";

interface Props {
  values: Assumptions;
  /** Spend limits worked out for `scenario` and the spending rule. */
  benchmarks: Benchmarks;
  /** The plan's success rate in the simulated markets, from 0 to 1. */
  successRate: number;
  scenario: ScenarioDefinition;
  /** Whether guardrails adjust the spending. */
  flexible: boolean;
  extras: Extras;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
}

/** Where the plan's withdrawal rate sits against the usual rules and the most it can sustain. */
export function WithdrawalRate({ values, benchmarks, successRate, scenario, flexible, extras, age }: Props) {
  const { firstWithdrawal, initialWithdrawalRate, maxWithdrawalRate, realReturnRate, maxSustainableSpend } = benchmarks;
  // What the limits assume, for the guidance below: "in the Early crash scenario with guardrails".
  const context = (scenario.key === "steady" ? "" : ` in the ${scenario.shortLabel} scenario`) + (flexible ? " with guardrails" : "");

  const { tone, text: guidance } = spendGuidance({
    successRate,reserve:extras.reserve,target:(extras.target??90)/100,
    withdrawalRate: initialWithdrawalRate,
    spend: values.spend,
    maxSustainableSpend,
    horizonYears: values.years,
    context
  });
  const ToneIcon = toneIcon[tone];

  // Gauge scale: always shows 3% and 4%, stretches to fit your rate and the max sustainable rate.
  const scaleMax = Math.min(12, Math.max(6, Math.ceil(Math.max(initialWithdrawalRate, maxWithdrawalRate, 4) + 1)));
  const at = (rate: number) => Math.min(100, Math.max(0, (rate / scaleMax) * 100));
  const align = (pct: number) => (pct < 10 ? "start" : pct > 90 ? "end" : "center");
  const maxAt = at(maxWithdrawalRate);

  // What the rate measures, when it isn't simply year 1's withdrawals.
  const rateNotes = firstWithdrawal
    ? [
        ...(firstWithdrawal.year > 1 ? [`${capitalize(fromYear(firstWithdrawal.year, age))}, when you first draw on your savings.`] : []),
        ...(firstWithdrawal.hasBills ? ["Includes regular costs."] : []),
        ...(firstWithdrawal.leavesOut ? ["Leaves out income that stops."] : [])
      ]
    : [];

  return (
    <div className={`rate-block tone-${tone}`}>
      <div className="rate-head">
        <h3 className="block-title">Your withdrawal rate</h3>
        <span className="rate-value">
          {formatRate(initialWithdrawalRate)}<small>/yr</small>
        </span>
      </div>
      {rateNotes.length > 0 && <p className="field-hint">{rateNotes.join(" ")}</p>}

      <div className="gauge" aria-hidden="true">
        <span className={`gauge-max align-${align(maxAt)}`} style={{ left: `${maxAt}%` }}>
          Max {maxWithdrawalRate.toFixed(1)}%
        </span>
        <div className="gauge-track">
          <span className="gauge-fill" style={{ width: `${at(initialWithdrawalRate)}%` }} />
        </div>
        <span className="gauge-pin" style={{ left: `${maxAt}%` }} />
        {[3, 4].map(rate => (
          <span key={rate} className="gauge-tick" style={{ left: `${at(rate)}%` }}>
            {rate}%
          </span>
        ))}
        <span className="gauge-knob" style={{ left: `${at(initialWithdrawalRate)}%` }} />
      </div>

      <p className="rate-note">
        <ToneIcon size={15} aria-hidden="true" />
        <span>{guidance}</span>
      </p>
      <p className="rate-meta">
        <span>Real return after inflation{extras.fee > 0 && " and fees"}</span>
        <b>{signedPercent(realReturnRate)}/yr</b>
      </p>
    </div>
  );
}
