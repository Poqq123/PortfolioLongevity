import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, Check, RotateCcw, TriangleAlert } from "lucide-react";
import {
  clampInput,
  currency,
  formatInput,
  inputConfig,
  inputs,
  maxCutInput,
  parseInput,
  shortcutSpends,
  type Assumptions,
  type Benchmarks,
  type InputKey,
  type ScenarioDefinition
} from "../lib/projection";
import { formatSuccess, signedPercent, spendGuidance, successVerdict } from "../lib/format";
import { Segmented } from "./Segmented";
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
  /** Whether guardrails adjust the spending, and the deepest cut they may make, in percent. */
  flexible: boolean;
  maxCut: number;
  onFlexibleChange: (on: boolean) => void;
  onMaxCutChange: (percent: number) => void;
  onChange: (key: InputKey, value: number) => void;
  onReset: () => void;
  /** Rendered last inside the card (the sticky mobile summary). */
  footer?: ReactNode;
}

const ruleOptions = [
  { value: "fixed", label: "Fixed", title: "Spending rises with inflation every year" },
  { value: "guardrails", label: "Guardrails", title: "Spending is cut after bad markets and raised after good ones" }
] as const;

export function Inputs({
  values,
  benchmarks,
  successRate,
  successSpend,
  odds,
  paths: pathCount,
  scenario,
  flexible,
  maxCut,
  onFlexibleChange,
  onMaxCutChange,
  onChange,
  onReset,
  footer
}: Props) {
  const [editing, setEditing] = useState<{ key: InputKey; draft: string } | null>(null);
  // Why a box doesn't show what was typed into it, until that input changes or is edited again.
  const [notice, setNotice] = useState<{ key: InputKey; text: string; value: number } | null>(null);
  const cancelEdit = useRef(false);
  const focusingClick = useRef(false);

  const commit = (key: InputKey) => {
    if (cancelEdit.current) {
      cancelEdit.current = false;
      setEditing(null);
      return;
    }
    if (editing && editing.key === key && editing.draft.trim() !== "") {
      const typed = `“${editing.draft.trim()}”`;
      const parsed = parseInput(key, editing.draft);
      const { min, max, low, high } = inputConfig(key);
      if (parsed === null) {
        const value = values[key];
        setNotice({ key, value, text: `Couldn’t read ${typed}, so this is still ${formatInput(key, value)}.` });
      } else {
        const value = clampInput(key, parsed);
        onChange(key, value);
        if (parsed < min) setNotice({ key, value, text: `${typed} is below the ${low} minimum, so this is set to ${formatInput(key, value)}.` });
        if (parsed > max) setNotice({ key, value, text: `${typed} is above the ${high} maximum, so this is set to ${formatInput(key, value)}.` });
      }
    }
    setEditing(null);
  };

  /** A change made any other way than typing leaves nothing to explain. */
  const change = (key: InputKey, value: number) => {
    setNotice(null);
    onChange(key, value);
  };

  const {
    initialWithdrawalRate,
    realReturnRate,
    standard4PercentSpend,
    conservative3PercentSpend,
    maxSustainableSpend,
    capitalPreservingSpend
  } = benchmarks;
  const maxSustainableRate = values.portfolio > 0 ? ((maxSustainableSpend * 12) / values.portfolio) * 100 : 0;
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
  const scaleMax = Math.min(12, Math.max(6, Math.ceil(Math.max(initialWithdrawalRate, maxSustainableRate, 4) + 1)));
  const at = (rate: number) => Math.min(100, Math.max(0, (rate / scaleMax) * 100));
  const align = (pct: number) => (pct < 10 ? "start" : pct > 90 ? "end" : "center");
  const maxAt = at(maxSustainableRate);

  // `value` is exactly what a shortcut sets, and the key its odds are stored under.
  const shortcuts = shortcutSpends(benchmarks);
  const paths = pathCount.toLocaleString("en-US");
  const budget = flexible ? "starting monthly budget" : "monthly budget";
  const withGuardrails = flexible ? ", with guardrails adjusting it each year" : "";
  const thenSpend = flexible ? "then adjusted by the guardrails" : "raised with inflation";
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
      title: `Withdraw 3% a year (${currency(Math.round(conservative3PercentSpend * 12))} in year 1), ${thenSpend}.`
    },
    {
      id: "rule4",
      name: "4% rule",
      note: "The classic 30-year guideline",
      value: shortcuts.rule4,
      unavailable: null,
      title: `Withdraw 4% a year (${currency(Math.round(standard4PercentSpend * 12))} in year 1), ${thenSpend}.`
    },
    {
      id: "preserve",
      name: "Keep buying power",
      note: stress ? `Ends with today’s buying power (${scenario.shortLabel})` : "After-inflation gains only, with steady returns",
      value: shortcuts.preserve,
      unavailable: capitalPreservingSpend < 1
        ? (stress ? "Out of reach in this scenario" : "Needs returns above inflation")
        : null,
      title: stress
        ? `The highest ${budget} that still ends all ${values.years} years with your starting buying power, if markets follow the ${scenario.shortLabel} scenario${withGuardrails}.`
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
  const spendInput = inputConfig("spend");
  const floorSpend = Math.round(values.spend * (1 - maxCut / 100));
  const cutFill = ((maxCut - maxCutInput.min) / (maxCutInput.max - maxCutInput.min)) * 100;

  return (
    <section className="card inputs-card" aria-labelledby="inputs-title">
      <div className="inputs-head">
        <div>
          <h2 id="inputs-title">Your assumptions</h2>
          <p className="card-sub">Drag a slider or type an exact value.</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setNotice(null);
            onReset();
          }}
          title="Restore the default inputs"
        >
          <RotateCcw size={14} aria-hidden="true" />
          Reset
        </button>
      </div>

      <div className="fields">
        {inputs.map(({ key, label, hint, min, max, step, low, high }) => {
          const value = values[key];
          const formatted = formatInput(key, value);
          const note = notice?.key === key && notice.value === value ? notice.text : null;
          const fill = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
          return (
            <div className="field" key={key}>
              <div className="field-head">
                <label htmlFor={key}>{label}</label>
                <input
                  className="field-value"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`${label}, exact value`}
                  aria-describedby={note ? `${key}-note` : undefined}
                  title={`Type an exact value between ${low} and ${high}`}
                  value={editing?.key === key ? editing.draft : formatted}
                  onFocus={event => {
                    // Swap the formatted text for the raw number, then select it so typing replaces it.
                    const field = event.currentTarget;
                    setNotice(null);
                    flushSync(() => setEditing({ key, draft: String(value) }));
                    field.select();
                  }}
                  onMouseDown={event => {
                    focusingClick.current = document.activeElement !== event.currentTarget;
                  }}
                  onMouseUp={event => {
                    // The click that focused the field shouldn't collapse that selection to a caret.
                    if (focusingClick.current) event.preventDefault();
                    focusingClick.current = false;
                  }}
                  onChange={event => setEditing({ key, draft: event.currentTarget.value })}
                  onBlur={() => commit(key)}
                  onKeyDown={event => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      cancelEdit.current = true;
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
              <p className="field-hint" id={`${key}-hint`}>
                {key === "spend" && flexible
                  ? "What you withdraw each month in year 1. It rises with inflation unless the guardrails below adjust it."
                  : hint}
              </p>
              <div role="status">
                {note && (
                  <p className="field-note" id={`${key}-note`}>
                    <TriangleAlert size={13} aria-hidden="true" />
                    <span>{note}</span>
                  </p>
                )}
              </div>
              <input
                id={key}
                className="range"
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                aria-valuetext={formatted}
                aria-describedby={`${key}-hint`}
                style={{ "--fill": `${fill}%` } as CSSProperties}
                onChange={event => change(key, event.currentTarget.valueAsNumber)}
              />
              <div className="range-limits" aria-hidden="true">
                <span>{low}</span>
                <span>{high}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rule-block">
        <div className="rule-intro">
          <div className="rule-head">
            <h3 className="block-title" id="rule-title">Spending rule</h3>
            <Segmented
              labelledBy="rule-title"
              value={flexible ? "guardrails" : "fixed"}
              onChange={value => onFlexibleChange(value === "guardrails")}
              options={ruleOptions}
            />
          </div>
          <p className="field-hint">
            {flexible
              ? "Each year, spending drops 10% if your withdrawal rate has climbed 20% above where it started, and rises 10% if it has fallen 20% below. A losing year skips the next inflation raise."
              : "Spending rises with inflation every year, whatever the markets do."}
          </p>
        </div>
        {flexible && (
          <div className="field">
            <div className="field-head">
              <label htmlFor="max-cut">Deepest cut</label>
              <output className="field-output" htmlFor="max-cut">{maxCut}%</output>
            </div>
            <p className="field-hint" id="max-cut-hint">
              Spending never drops below {currency(floorSpend)}/mo in today’s dollars.
            </p>
            <input
              id="max-cut"
              className="range"
              type="range"
              min={maxCutInput.min}
              max={maxCutInput.max}
              step={maxCutInput.step}
              value={maxCut}
              aria-valuetext={`${maxCut}%`}
              aria-describedby="max-cut-hint"
              style={{ "--fill": `${cutFill}%` } as CSSProperties}
              onChange={event => onMaxCutChange(event.currentTarget.valueAsNumber)}
            />
            <div className="range-limits" aria-hidden="true">
              <span>{maxCutInput.min}%</span>
              <span>{maxCutInput.max}%</span>
            </div>
          </div>
        )}
      </div>

      <div className="inputs-extras">
        <div className={`rate-block tone-${tone}`}>
          <div className="rate-head">
            <h3 className="block-title">Withdrawal rate</h3>
            <span className="rate-value">
              {initialWithdrawalRate.toFixed(2)}%<small>/yr</small>
            </span>
          </div>

          <div className="gauge" aria-hidden="true">
            <span className={`gauge-max align-${align(maxAt)}`} style={{ left: `${maxAt}%` }}>
              Max {maxSustainableRate.toFixed(1)}%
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
            <span>Real return after inflation</span>
            <b>{signedPercent(realReturnRate)}/yr</b>
          </p>
        </div>

        <div className="targets">
          <h3 className="block-title" id="targets-title">Set monthly spend to</h3>
          <ul className="target-list" aria-labelledby="targets-title">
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
                    onClick={() => change("spend", target.value)}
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

      {footer}
    </section>
  );
}
