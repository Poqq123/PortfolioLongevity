import { useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
import {
  clampInput,
  currency,
  defaults,
  formatInput,
  inputConfig,
  inputKind,
  maxCutInput,
  shortcutSpends,
  type Assumptions,
  type Benchmarks,
  type FirstWithdrawal,
  type InputKey,
  type ScenarioDefinition
} from "../lib/projection";
import { ageInput, describeReach, sensibleYears, type Ages } from "../lib/ages";
import { clampWhole, hasCashFlow, type Extras } from "../lib/extras";
import { capitalize, formatRate, formatSuccess, fromYear, signedPercent, spendGuidance, successVerdict } from "../lib/format";
import { MIXES, mixOf } from "../lib/mix";
import { Fold } from "./Fold";
import { IncomeInputs, MoreInputs } from "./MoreInputs";
import { Segmented } from "./Segmented";
import { toneIcon } from "./toneIcon";
import { FieldNote, ValueBox, type BoxNotice } from "./ValueBox";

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
  extras: Extras;
  ages: Ages | null;
  /** What was left out of the plan when your age last changed, because it's over by then. */
  over: string[];
  onExtrasChange: (extras: Extras) => void;
  onAgesChange: (ages: Ages | null) => void;
  onFlexibleChange: (on: boolean) => void;
  onMaxCutChange: (percent: number) => void;
  onChange: (key: InputKey, value: number) => void;
  onReset: () => void;
  /** The choice of market model. */
  models: ReactNode;
  /** Rendered last inside the card (the sticky mobile summary). */
  footer?: ReactNode;
}

const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });

const ruleOptions = [
  { value: "fixed", label: "Fixed", title: "Spending rises with inflation every year" },
  { value: "guardrails", label: "Guardrails", title: "Spending is cut after bad markets and raised after good ones" }
] as const;

const mixOptions = MIXES.map(({ stocks, rate, volatility }) => ({
  value: String(stocks),
  label: `${stocks}%`,
  title: `${stocks}% stocks${stocks < 100 ? `, ${100 - stocks}% bonds` : ""}: ${rate.toFixed(1)}% return, ${volatility.toFixed(1)}% volatility`
}));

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
  extras,
  ages,
  over,
  onExtrasChange,
  onAgesChange,
  onFlexibleChange,
  onMaxCutChange,
  onChange,
  onReset,
  models,
  footer
}: Props) {
  // Why a box doesn't show what was typed into it, until that input changes or is edited again.
  const [notice, setNotice] = useState<(BoxNotice & { key: InputKey | keyof Ages }) | null>(null);
  const noteFor = (key: InputKey | keyof Ages, value: number | null) =>
    notice?.key === key && notice.value === value ? notice.text : null;
  const age = ages?.you ?? null;

  /** A change made any other way than typing leaves nothing to explain. */
  const change = (key: InputKey, value: number) => {
    setNotice(null);
    onChange(key, value);
  };

  const mix = mixOf(values);
  const changeMix = (stocks: string) => {
    const picked = MIXES.find(item => String(item.stocks) === stocks);
    if (!picked) return;
    change("rate", picked.rate);
    change("volatility", picked.volatility);
  };

  const changeAge = (you: number) => {
    onAgesChange({ partner: null, ...ages, you });
    // The horizon a plan starts with is for early retirees, so it can run to 120 for someone who's 60.
    const years = ages || values.years !== defaults.years ? null : sensibleYears(you, values.years);
    if (years === null) return;
    const horizon = clampInput("years", years);
    onChange("years", horizon);
    setNotice({ key: "years", value: horizon, text: `Almost nobody your age lives ${values.years} more years, so this is set to ${formatInput("years", horizon)}.` });
  };

  const {
    firstWithdrawal,
    initialWithdrawalRate,
    maxWithdrawalRate,
    realReturnRate,
    maxSustainableSpend,
    capitalPreservingSpend
  } = benchmarks;
  const afterTax = extras.tax > 0 ? ", after tax" : "";
  const besides = extras.bills.some(bill => bill.monthly > 0) ? " besides the regular costs below" : "";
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
  const floorSpend = Math.round(values.spend * (1 - maxCut / 100));
  const cutFill = ((maxCut - maxCutInput.min) / (maxCutInput.max - maxCutInput.min)) * 100;

  /** One of the main inputs, with a box and a slider. */
  const field = (key: InputKey) => {
    const { label, hint, min, max, step, low, high } = inputConfig(key);
    const value = values[key];
    const formatted = formatInput(key, value);
    const note = noteFor(key, value);
    const fill = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
    return (
      <div className="field">
        <div className="field-head">
          <label htmlFor={key}>{label}</label>
          <ValueBox
            {...{ min, max, low, high, value }}
            format={next => formatInput(key, next)}
            kind={inputKind(key)}
            clamp={next => clampInput(key, next)}
            onChange={next => onChange(key, next)}
            onNotice={next => setNotice(next && { key, ...next })}
            label={`${label}, exact value`}
            describedBy={note ? `${key}-note` : undefined}
          />
        </div>
        <p className="field-hint" id={`${key}-hint`}>
          {key === "years" && ages
            ? `How long the money needs to last: until you’re ${ages.you + value}${ages.partner === null ? "" : ` and your partner is ${ages.partner + value}`}. ${describeReach(ages, value)}`
            : key === "spend" && flexible
              ? `What you spend each month in year 1${besides}${afterTax}. It rises with inflation unless the guardrails below adjust it.`
              : key === "spend" && (besides || afterTax)
                ? `What you spend each month in year 1${besides}${afterTax}. It rises with inflation every year.`
                : hint}
        </p>
        <FieldNote id={`${key}-note`} text={note} />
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
  };

  return (
    <section className="card inputs-card" aria-labelledby="inputs-title">
      <div className="inputs-head">
        <div>
          <h2 id="inputs-title">Your assumptions</h2>
          <p className="card-sub">Start with these. Everything folded below is already filled in.</p>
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
        {field("portfolio")}
        {field("spend")}
        <AgeBox
          id="age"
          label="Your age"
          value={age}
          hint={ages
            ? "The plan goes by your age. If you change it, everything stays at the age you planned it for."
            : "Optional. The plan then goes by your age instead of years, and shows the chance your money lasts as long as you live."}
          note={noteFor("you", age) ?? (over.length > 0 ? `Left out, as it’s over by ${age}: ${allOf.format(over)}.` : null)}
          onNotice={next => setNotice(next && { key: "you", ...next })}
          onChange={changeAge}
          onClear={() => onAgesChange(null)}
        />
        {ages && (
          <AgeBox
            id="partner-age"
            label="Partner’s age"
            value={ages.partner}
            hint={ages.partner === null
              ? "Optional. The money then has to last as long as either of you lives."
              : "Only counts towards how long the money has to last. Every other age in the plan is yours."}
            note={noteFor("partner", ages.partner)}
            onNotice={next => setNotice(next && { key: "partner", ...next })}
            onChange={partner => onAgesChange({ ...ages, partner })}
            onClear={() => onAgesChange({ ...ages, partner: null })}
          />
        )}
        {field("years")}
        <IncomeInputs extras={extras} horizonYears={values.years} age={age} onChange={onExtrasChange} />
      </div>

      <div className={`rate-block tone-${tone}`}>
        <div className="rate-head">
          <h3 className="block-title">Withdrawal rate</h3>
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

      <Fold title="Spending shortcuts" summary={`90% success: ${currency(successSpend)}/mo`}>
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
      </Fold>

      <Fold
        title="Returns and inflation"
        summary={[...(mix ? [`${mix.stocks}% stocks`] : []), `${formatInput("rate", values.rate)} return`, `${formatInput("volatility", values.volatility)} volatility`, `${formatInput("inflation", values.inflation)} inflation`].join(" · ")}
      >
        <div className="more-body fields">
          <div className="field mix-field">
            <span className="mix-label" id="mix-label">Stocks in your mix</span>
            <p className="field-hint">
              {mix
                ? `With ${mix.stocks < 100 ? `the other ${100 - mix.stocks}% in bonds` : "no bonds"}, it earned ${mix.rate.toFixed(1)}% a year from 1928 to 2025, with ${mix.volatility.toFixed(1)}% volatility. The future may pay less.`
                : "Optional. Fills in the return and volatility below with what that mix of stocks and bonds earned from 1928 to 2025."}
            </p>
            <Segmented className="segmented-mix" labelledBy="mix-label" value={mix ? String(mix.stocks) : null} onChange={changeMix} options={mixOptions} />
          </div>
          {field("rate")}
          {field("volatility")}
          {field("inflation")}
        </div>
      </Fold>

      <MoreInputs extras={extras} horizonYears={values.years} age={age} onChange={onExtrasChange} />

      {models}

      <Fold title="Spending rule" summary={flexible ? `Guardrails, with cuts up to ${maxCut}%` : "Fixed: rises with inflation every year"}>
        <div className="rule-block">
          <div className="rule-intro">
            <Segmented
              label="Spending rule"
              value={flexible ? "guardrails" : "fixed"}
              onChange={value => onFlexibleChange(value === "guardrails")}
              options={ruleOptions}
            />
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
                {extras.change
                  ? `Spending never drops more than ${maxCut}% below what you’ve planned for that year.`
                  : `Spending never drops below ${currency(floorSpend)}/mo in today’s dollars.`}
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
      </Fold>

      {footer}
    </section>
  );
}

interface AgeBoxProps {
  id: string;
  label: string;
  hint: string;
  value: number | null;
  note: string | null;
  onNotice: (notice: BoxNotice | null) => void;
  onChange: (age: number) => void;
  onClear: () => void;
}

/** An age, which can be left empty. */
function AgeBox({ id, label, hint, value, note, onNotice, onChange, onClear }: AgeBoxProps) {
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        <ValueBox
          {...ageInput}
          {...{ id, label, value, onNotice, onChange, onClear }}
          kind="years"
          format={String}
          clamp={next => clampWhole(next, ageInput)}
          placeholder="Not set"
          describedBy={note ? `${id}-note ${id}-hint` : `${id}-hint`}
        />
      </div>
      <p className="field-hint" id={`${id}-hint`}>{hint}</p>
      <FieldNote id={`${id}-note`} text={note} />
    </div>
  );
}
