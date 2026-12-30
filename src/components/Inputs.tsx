import { useState, type CSSProperties, type ReactNode } from "react";
import { RotateCcw, Undo2 } from "lucide-react";
import {
  clampInput,
  currency,
  defaults,
  formatInput,
  inputConfig,
  inputKind,
  maxCutInput,
  type Assumptions,
  type InputKey
} from "../lib/projection";
import { ageInput, describeReach, sensibleYears, type Ages } from "../lib/ages";
import { describeBenefits } from "../lib/couple";
import { aloneInput, aloneLess, clampWhole, describeRates, withAloneLess, type Extras } from "../lib/extras";
import { MIXES, mixOf } from "../lib/mix";
import { Goals, AccountsEditor, TaxReset } from "./Goals";
import {describeExtras} from "../lib/extras";
import { Fold } from "./Fold";
import { InputRow } from "./InputRow";
import { MoneyItems, TaxesAndFees } from "./MoreInputs";
import type { BoxNotice, Notices } from "./notices";
import { Segmented } from "./Segmented";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  values: Assumptions;
  /** Whether guardrails adjust the spending, and the deepest cut they may make, in percent. */
  flexible: boolean;
  maxCut: number;
  assumption?:string; convert?:(spend:number,extras:Extras)=>void;
  extras: Extras;
  ages: Ages | null;
  /** What was left out of the plan when your age last changed, because it's over by then. */
  over: string[];
  notices: Notices;
  onExtrasChange: (extras: Extras) => void;
  onAgesChange: (ages: Ages | null) => void;
  onFlexibleChange: (on: boolean) => void;
  onMaxCutChange: (percent: number) => void;
  onChange: (key: InputKey, value: number) => void;
  onReset: () => void;
  /** Brings back the plan from before a reset, or null when there's none to bring back. */
  onUndoReset: (() => void) | null;
  /** The choice of market model. */
  models: ReactNode;
  /** Monthly amounts to pick from, under the spending rule. */
  shortcuts: ReactNode;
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

export function Inputs({ assumption,convert,
  values,
  flexible,
  maxCut,
  extras,
  ages,
  over,
  notices,
  onExtrasChange,
  onAgesChange,
  onFlexibleChange,
  onMaxCutChange,
  onChange,
  onReset,
  onUndoReset,
  models,
  shortcuts
}: Props) {
  const [simple,setSimple]=useState(()=>{try{return localStorage.getItem("longview.simple")==="1"}catch{return false}});
  function choose(simple:boolean){
    setSimple(simple);
    setExpanded(true);
    try{localStorage.setItem("longview.simple",simple?"1":"0")}catch{ /* preference is optional */ }
  }
  const [expanded, setExpanded] = useState(false);
  const { noteFor, setNotice } = notices;
  const age = ages?.you ?? null;

  /** A change made any other way than typing leaves nothing to explain. */
  const change = (key: InputKey, value: number) => {
    setNotice(key, null);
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
    // The horizon's limits move with your age, so a note about them no longer holds.
    setNotice("years", null);
    // The horizon a plan starts with is for early retirees, so it can run to 120 for someone who's 60.
    const years = ages || values.years !== defaults.years ? null : sensibleYears(you, values.years);
    if (years === null) return;
    const horizon = clampInput("years", years);
    onChange("years", horizon);
    setNotice("years", { value: you + horizon, text: `Almost nobody your age lives ${values.years} more years, so this is set to ${you + horizon}.` });
  };

  const floorSpend = Math.round(values.spend * (1 - maxCut / 100));
  const cutFill = ((maxCut - maxCutInput.min) / (maxCutInput.max - maxCutInput.min)) * 100;

  const slider = (key: InputKey, id: string, label?: string) => {
    const { min, max, step, low, high } = inputConfig(key);
    const value = values[key];
    const fill = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
    return (
      <>
        <input
          id={id}
          className="range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          aria-valuetext={formatInput(key, value)}
          aria-describedby={`${key}-hint`}
          style={{ "--fill": `${fill}%` } as CSSProperties}
          onChange={event => change(key, event.currentTarget.valueAsNumber)}
        />
        <div className="range-limits" aria-hidden="true">
          <span>{low}</span>
          <span>{high}</span>
        </div>
      </>
    );
  };

  /** One of the main amounts: a box on one line, with a slider below it if it's one to play with. */
  const amountRow = (key: "portfolio" | "spend", help: string, withSlider = false) => {
    const { label, min, max, step, low, high } = inputConfig(key);
    const value = values[key];
    const note = noteFor(key, value);
    return (
      <InputRow
        id={key}
        label={label}
        help={help}
        note={note}
        box={
          <ValueBox
            {...{ id: key, label, min, max, low, high, value }}
            format={next => formatInput(key, next)}
            kind={inputKind(key)}
            clamp={next => clampInput(key, next)}
            onChange={next => onChange(key, next)}
            onNotice={next => setNotice(key, next)}
            describedBy={note ? `${key}-note ${key}-hint` : `${key}-hint`}
          />
        }
      >
        {withSlider && (
          <div className="spend-step">
            <button type="button" aria-label={`Decrease spending by ${currency(step)}`} disabled={value <= min}
              onClick={() => change(key, Math.max(min, value - step))}>−</button>
            {slider(key, `${key}-slider`, `${label}, slider`)}
            <button type="button" aria-label={`Increase spending by ${currency(step)}`} disabled={value >= max}
              onClick={() => change(key, Math.min(max, value + step))}>+</button>
          </div>
        )}
      </InputRow>
    );
  };

  // With an age, the horizon reads as the age the plan runs to.
  const offset = age ?? 0;
  const horizon = inputConfig("years");
  const end = values.years + offset;
  const yearsNote = noteFor("years", end);

  /** One of the assumptions that are already filled in, with its help, a box and a slider. */
  const field = (key: "rate" | "volatility" | "inflation") => {
    const { label, hint, min, max, low, high } = inputConfig(key);
    const value = values[key];
    const note = noteFor(key, value);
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
            onNotice={next => setNotice(key, next)}
            label={`${label}, exact value`}
            describedBy={note ? `${key}-note` : undefined}
          />
        </div>
        <p className="field-hint" id={`${key}-hint`}>{hint}</p>
        <FieldNote id={`${key}-note`} text={note} />
        {slider(key, key)}
      </div>
    );
  };

  return (
    <section className={`card inputs-card${simple||expanded ? " expanded" : ""}`} aria-labelledby="inputs-title">
      <div className="inputs-head">
        <h2 id="inputs-title">Your plan</h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm reset-plan"
          title={onUndoReset ? "Bring back the plan from before the reset" : "Restore the default inputs"}
          onClick={event => {
            // The second click of a double click would undo what the first one did.
            if (event.detail > 1) return;
            (onUndoReset ?? onReset)();
          }}
        >
          {onUndoReset ? <Undo2 size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
          {onUndoReset ? "Undo reset" : "Reset"}
        </button>
        <span className="sr-only" role="status">{onUndoReset ? "Your plan was reset. You can undo it." : ""}</span>
        <button type="button" className="expand-plan" hidden={simple} aria-expanded={expanded} aria-controls="plan-details" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Done" : "Edit plan"}
        </button>
      </div>

      <div className="filters modes">{["Simple","Advanced"].map((name,i)=><button key={name} type="button" aria-pressed={simple===(i===0)} onClick={()=>choose(i===0)}>{name}</button>)}</div>
      {simple&&<div className="tools">
        <p>{values.rate}% return · {values.volatility}% volatility · {values.inflation}% inflation · {flexible?"Cuts up to "+maxCut+"%":"Fixed spending"} · {assumption}</p>
        <p>{describeExtras(extras,age).join(" · ")}</p>
        <button className="link-btn" type="button" onClick={()=>choose(false)}>Edit assumptions</button>
      </div>}
      <div className="monthly-row">
        {amountRow(
          "spend",
          `What you spend each month in year 1${extras.bills.some(bill => bill.monthly > 0) ? ", besides the regular costs below" : ""}${extras.tax > 0 ? ", after tax" : ""}. It rises with inflation ${flexible ? "unless the guardrails adjust it" : "every year"}.`,
          true
        )}
      </div>
      <div id="plan-details">
        {!simple&&<Fold title="Spending rule" summary={flexible ? `Guardrails, cuts up to ${maxCut}%` : "Fixed"}>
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
            {shortcuts}
          </div>
        </Fold>}
        <div className="plan-rows">
          {amountRow("portfolio", inputConfig("portfolio").hint)}
          <AgeRow
            id="age"
            label="Your age"
            value={age}
            help={ages
              ? "The plan goes by your age. If you change it, everything stays at the age you planned it for. Clear it to go by years."
              : "Optional. The plan then goes by your age instead of years, and shows the chance your money lasts as long as you live."}
            note={noteFor("you", age) ?? (over.length > 0 ? `Left out, as it’s over by ${age}: ${allOf.format(over)}.` : null)}
            onNotice={next => setNotice("you", next)}
            onChange={changeAge}
            onClear={() => onAgesChange(null)}
          />
          {ages && (
            <AgeRow
              id="partner-age"
              label="Partner’s age"
              value={ages.partner}
              help={ages.partner === null
                ? "Optional. The money then has to last as long as either of you lives."
                : "Only counts towards the chance savings outlast both of you. Every other age in the plan is yours."}
              note={noteFor("partner", ages.partner)}
              onNotice={next => setNotice("partner", next)}
              onChange={partner => onAgesChange({ ...ages, partner })}
              onClear={() => onAgesChange({ ...ages, partner: null })}
            />
          )}
          {ages && ages.partner !== null && (
            <InputRow
              id="alone"
              label="Spending for one"
              help={[
                "How much less one of you spends after the other dies.",
                describeBenefits(extras),
                "This changes the chance savings outlast both of you. Everything else on the page has you both living to the end of the plan."
              ].filter(Boolean).join(" ")}
              note={noteFor("alone", aloneLess(extras))}
              box={
                <ValueBox
                  {...aloneInput}
                  id="alone"
                  label="Spending for one"
                  value={aloneLess(extras)}
                  format={less => `${less}% less`}
                  kind="percent"
                  clamp={less => clampWhole(less, aloneInput)}
                  onChange={less => onExtrasChange(withAloneLess(extras, less))}
                  onNotice={next => setNotice("alone", next)}
                  describedBy={noteFor("alone", aloneLess(extras)) ? "alone-note alone-hint" : "alone-hint"}
                />
              }
            />
          )}
          <InputRow
            id="years"
            label={ages ? "Plan until age" : horizon.label}
            help={ages
              ? `How long the money needs to last: ${values.years} years, until you’re ${end}${ages.partner === null ? "" : ` and your partner is ${ages.partner + values.years}`}. ${describeReach(ages, values.years)}`
              : horizon.hint}
            note={yearsNote}
            box={
              <ValueBox
                id="years"
                label={ages ? "Plan until age" : horizon.label}
                min={horizon.min + offset}
                max={horizon.max + offset}
                low={ages ? `age ${horizon.min + offset}` : horizon.low}
                high={ages ? `age ${horizon.max + offset}` : horizon.high}
                value={end}
                format={next => (ages ? String(next) : formatInput("years", next))}
                kind="years"
                clamp={next => clampInput("years", next - offset) + offset}
                onChange={next => onChange("years", next - offset)}
                onNotice={next => setNotice("years", next)}
                describedBy={yearsNote ? "years-note years-hint" : "years-hint"}
              />
            }
          />
          <Goals extras={extras} change={onExtrasChange} notices={notices}/>
          {!simple&&<><h3 className="sublabel">Income and costs</h3>
          <MoneyItems extras={extras} horizonYears={values.years} age={age} couple={ages !== null && ages.partner !== null} notices={notices} onChange={onExtrasChange} /></>}
        </div>

        <div className="presets" hidden={simple}>
          <h3 className="presets-title">Assumptions</h3>
          <Fold title="Returns and inflation" summary={`${formatInput("rate", values.rate)} · ${formatInput("inflation", values.inflation)}`}>
            <div className="fields">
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

          <Fold title="Taxes and fees" summary={extras.taxIncluded?"Taxes included · "+extras.fee+"% fee":describeRates(extras)}>
            {extras.taxIncluded&&convert&&<TaxReset key={JSON.stringify(extras.incomes)} extras={extras} convert={convert}/>}
            <TaxesAndFees extras={extras} notices={notices} onChange={onExtrasChange} />
          </Fold>

          {(extras.accounts||import.meta.env.VITE_LONGVIEW_ACCOUNTS!=="false")&&<Fold title="Withdrawal accounts" summary={extras.accounts?"Separate":"Pooled"}>
            <AccountsEditor key={JSON.stringify([values.portfolio,extras.accounts,extras.taxIncluded])} extras={extras} total={values.portfolio} change={onExtrasChange}/>
          </Fold>}
          {models}
        </div>
      </div>
    </section>
  );
}

interface AgeRowProps {
  id: string;
  label: string;
  help: string;
  value: number | null;
  note: string | null;
  onNotice: (notice: BoxNotice | null) => void;
  onChange: (age: number) => void;
  onClear: () => void;
}

/** An age, which can be left empty. */
function AgeRow({ id, label, help, value, note, onNotice, onChange, onClear }: AgeRowProps) {
  return (
    <InputRow
      {...{ id, label, help, note }}
      box={
        <ValueBox
          {...ageInput}
          {...{ id, label, value, onNotice, onChange, onClear }}
          kind="years"
          format={String}
          clamp={next => clampWhole(next, ageInput)}
          placeholder="Add"
          describedBy={note ? `${id}-note ${id}-hint` : `${id}-hint`}
        />
      }
    />
  );
}
