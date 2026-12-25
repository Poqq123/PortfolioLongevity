import { ArrowRight, Check } from "lucide-react";
import { currency, inputConfig, shortcutSpends, type Assumptions, type Benchmarks, type FirstWithdrawal, type ScenarioDefinition } from "../lib/projection";
import { hasCashFlow, type Extras } from "../lib/extras";
import { capitalize, formatRate, formatSuccess, fromYear, signedPercent, spendGuidance, successVerdict } from "../lib/format";
import { toneIcon } from "./toneIcon";

interface Props {
  values: Assumptions;
  /** Spend limits worked out for `scenario` and the spending rule. */
  benchmarks: Benchmarks;
  /** The plan's success rate in the simulated markets, from 0 to 1. */
  successRate: number;
  /** The 90% success shortcut's spend (`SUCCESS_TARGET`), in the same simulated markets and spending rule as the results. */
  successSpend: number;
  /** Each shortcut's success rate in those markets, keyed by the spend it sets. */
  odds: ReadonlyMap<number, number>;
  /** How many simulated markets the odds come from. */
  paths: number;
  scenario: ScenarioDefinition;
  /** Whether guardrails adjust the spending. */
  flexible: boolean;
  extras: Extras;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  onChange: (spend: number) => void;
}

/** Where the plan's withdrawal rate sits against the usual rules, and other spends to pick from. */
export function SpendingLevels({ values, benchmarks, successRate, successSpend, odds, paths: pathCount, scenario, flexible, extras, age, onChange }: Props) {
  const {
    firstWithdrawal,
    initialWithdrawalRate,
    maxWithdrawalRate,
    realReturnRate,
    maxSustainableSpend,
    capitalPreservingSpend
  } = benchmarks;
  const hasIncome = extras.incomes.some(income => income.monthly > 0);
  const moving = hasCashFlow(extras);
  const stress = scenario.key !== "steady";
  // What the limits assume, for the guidance below: "in the Early crash scenario with guardrails".
  const context = (stress ? ` in the ${scenario.shortLabel} scenario` : "") + (flexible ? " with guardrails" : "");

  const { tone, text: guidance } = spendGuidance({
    successRate,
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

  // `value` is exactly what a shortcut sets, and the key its odds are stored under.
  const shortcuts = shortcutSpends(benchmarks);
  const paths = pathCount.toLocaleString("en-US");
  const budget = flexible ? "starting monthly budget" : "monthly budget";
  const withGuardrails = flexible ? ", with guardrails adjusting it each year" : "";
  const thenSpend = flexible ? "then adjusted by the guardrails" : "raised with inflation";
  const beforeTax = extras.tax > 0 ? " before tax" : "";
  const onTop = hasIncome ? " on top of income that lasts" : "";
  const ruleTitle = (percent: 3 | 4, withdrawal: FirstWithdrawal | null) =>
    withdrawal && withdrawal.year > 1
      ? `Withdraw ${percent}% a year of what your savings grow to by ${age === null ? "year" : "age"} ${(age ?? 1) + withdrawal.year - 1}, when you first draw on them. It comes on top of income that lasts, and ${flexible ? "the guardrails adjust it each year" : "rises with inflation"}.`
      : `Withdraw ${percent}% a year (${currency(Math.round(values.portfolio * (percent / 100)))}${beforeTax} in year 1)${onTop}, ${thenSpend}.`;
  const targets: { id: string; name: string; note: string; value: number; unavailable: string | null; title: string }[] = [
    {
      id: "success",
      name: "90% success",
      note: stress ? `Lasts in 9 of 10 simulations (${scenario.shortLabel})` : "Lasts in 9 of 10 simulated markets",
      value: successSpend,
      unavailable: null,
      title: stress
        ? `The highest ${budget} that lasts all ${values.years} years in at least 90% of the ${paths} simulated markets, each opening with the ${scenario.shortLabel} scenario${withGuardrails}.`
        : `The highest ${budget} that lasts all ${values.years} years in at least 90% of the ${paths} simulated markets${withGuardrails}.`
    },
    {
      id: "rule3",
      name: "3% rule",
      note: "Conservative, built for 40+ years",
      value: shortcuts.rule3,
      unavailable: null,
      title: ruleTitle(3, benchmarks.rule3Withdrawal)
    },
    {
      id: "rule4",
      name: "4% rule",
      note: "The classic 30-year guideline",
      value: shortcuts.rule4,
      unavailable: null,
      title: ruleTitle(4, benchmarks.rule4Withdrawal)
    },
    {
      id: "preserve",
      name: "Keep buying power",
      note: stress ? `Ends with today’s buying power (${scenario.shortLabel})` : moving ? "Ends with today’s buying power, with steady returns" : "After-inflation gains only, with steady returns",
      value: shortcuts.preserve,
      unavailable: capitalPreservingSpend < 1
        ? (stress ? "Out of reach in this scenario" : "Out of reach with these returns")
        : null,
      title: stress
        ? `The highest ${budget} that still ends all ${values.years} years with your starting buying power, if markets follow the ${scenario.shortLabel} scenario${withGuardrails}.`
        : moving
          ? `The highest ${budget} that still ends all ${values.years} years with your starting buying power, under steady returns${withGuardrails}.`
          : `With steady returns, spends only post-inflation gains, so your starting buying power never shrinks${withGuardrails}.`
    },
    {
      id: "max",
      name: "Max sustainable",
      note: stress ? `Lasts exactly ${values.years} years (${scenario.shortLabel})` : `Lasts exactly ${values.years} years with steady returns`,
      value: shortcuts.max,
      unavailable: null,
      title: stress
        ? `The highest ${budget} that lasts all ${values.years} years if markets follow the ${scenario.shortLabel} scenario${withGuardrails}.`
        : `The highest ${budget} that lasts all ${values.years} years under steady returns${withGuardrails}.`
    }
  ];
  // What the rate measures, when it isn't simply year 1's withdrawals.
  const rateNotes = firstWithdrawal
    ? [
        ...(firstWithdrawal.year > 1 ? [`${capitalize(fromYear(firstWithdrawal.year, age))}, when you first draw on your savings.`] : []),
        ...(firstWithdrawal.hasBills ? ["Includes regular costs."] : []),
        ...(firstWithdrawal.leavesOut ? ["Leaves out income that stops."] : [])
      ]
    : [];
  const spendInput = inputConfig("spend");

  return (
    <div className="levels">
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

      <div>
        <p className="field-hint targets-hint">Pick one to set your monthly spend to it.</p>
        <ul className="target-list" aria-label="Monthly spends to choose from">
          {targets.map(target => {
            // A shortcut outside the spend range is switched off rather than quietly clamped.
            const outOfRange = target.value < spendInput.min
              ? `Below the ${spendInput.low}/mo minimum`
              : target.value > spendInput.max
                ? `Above the ${spendInput.high}/mo maximum`
                : null;
            const blocked = target.unavailable ?? outOfRange;
            const isCurrent = blocked === null && values.spend === target.value;
            // Each shortcut's odds in the same simulated markets, so the steady-return limits can't pass for safe.
            const rate = blocked === null ? odds.get(target.value) ?? null : null;
            return (
              <li key={target.id}>
                <button
                  type="button"
                  className={isCurrent ? "target is-current" : "target"}
                  disabled={blocked !== null}
                  title={target.title}
                  onClick={() => onChange(target.value)}
                >
                  <span className="target-text">
                    <span className="target-name">{target.name}</span>
                    <span className="target-note">{blocked ?? target.note}</span>
                  </span>
                  <span className="target-figures">
                    <span className="target-amount">
                      {currency(target.value)}
                      <small>/mo</small>
                    </span>
                    {rate !== null && (
                      <span className={`target-odds tone-${successVerdict(rate).tone}`}>{formatSuccess(rate)} success</span>
                    )}
                  </span>
                  {isCurrent ? <Check size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                  {isCurrent && <span className="sr-only"> (current spend)</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
