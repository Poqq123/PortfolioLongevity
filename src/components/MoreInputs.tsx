import { useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import {
  changeInput,
  changeYearInput,
  clampFee,
  clampTax,
  clampWhole,
  cleanChange,
  cleanLabel,
  costInput,
  describeExtras,
  feeInput,
  MAX_BILLS,
  MAX_COSTS,
  MAX_INCOMES,
  MAX_LABEL_LENGTH,
  monthlyInput,
  planYearInput,
  taxInput,
  type Extras,
  type MonthlyFlow,
  type OneOffCost
} from "../lib/extras";
import { currency, type AmountKind } from "../lib/projection";
import { Segmented } from "./Segmented";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  extras: Extras;
  horizonYears: number;
  onChange: (extras: Extras) => void;
}

type Notice = { key: string; text: string; value: number } | null;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const laterOptions = [
  { value: "same", label: "Same", title: "Spending keeps its buying power for the whole plan" },
  { value: "less", label: "Less", title: "Spending drops from a year you choose" },
  { value: "more", label: "More", title: "Spending goes up from a year you choose" }
] as const;

/** The optional parts of a plan, folded away until someone wants them. */
export function MoreInputs({ extras, horizonYears, onChange }: Props) {
  const inUse = describeExtras(extras);
  const [open, setOpen] = useState(inUse.length > 0);
  // Why a box doesn't show what was typed into it, until that input changes or is edited again.
  const [notice, setNotice] = useState<Notice>(null);
  const noteFor = (key: string, value: number) => (notice?.key === key && notice.value === value ? notice.text : null);
  const change = (next: Partial<Extras>) => {
    setNotice(null);
    onChange({ ...extras, ...next });
  };

  const changeCost = (index: number, next: Partial<OneOffCost>) =>
    change({ costs: extras.costs.map((cost, i) => (i === index ? { ...cost, ...next } : cost)) });

  // Less spending is where most plans head, so that's what picking a direction starts from: 20% less from year 21,
  // or the middle of a shorter plan.
  const { change: later } = extras;
  const direction = later === null ? "same" : later.percent < 0 ? "less" : "more";
  const setLater = (size: number, from: number, to: "less" | "more") =>
    change({ change: cleanChange({ percent: to === "less" ? -size : size, from }) });
  const startYear = Math.min(21, Math.max(2, Math.round(horizonYears / 2) + 1));

  return (
    <details className="more" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <span className="block-title">Income, costs, taxes and fees</span>
          <span className="more-sub">{inUse.length > 0 ? capitalize(inUse.join(" · ")) : "None added"}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="more-body fields">
        <div className="field flows">
          <h3 className="block-title">Income</h3>
          <p className="field-hint">
            Pay from work, Social Security, a pension or rent. It pays for your spending first, and anything over that is invested. Enter it before tax.
          </p>
          <MonthlyRows
            id="income"
            kind="income"
            flows={extras.incomes}
            most={MAX_INCOMES}
            horizonYears={horizonYears}
            placeholder="Name, such as Pension"
            add="Add income"
            start={{ name: extras.incomes.length === 0 ? "Social Security" : "", monthly: 0, from: 1, to: null, rises: true }}
            noteFor={noteFor}
            onNotice={setNotice}
            onChange={incomes => change({ incomes })}
          />
        </div>

        <div className="field flows">
          <h3 className="block-title">Regular costs</h3>
          <p className="field-hint">
            A mortgage, health insurance until Medicare, care late in life: paid every month in the years you choose, on top of your monthly spend.
          </p>
          <MonthlyRows
            id="bill"
            kind="cost"
            flows={extras.bills}
            most={MAX_BILLS}
            horizonYears={horizonYears}
            placeholder="Name, such as Health insurance"
            add="Add a regular cost"
            start={extras.bills.length === 0
              ? { name: "Mortgage", monthly: 0, from: 1, to: Math.min(10, horizonYears), rises: false }
              : { name: "", monthly: 0, from: 1, to: null, rises: true }}
            noteFor={noteFor}
            onNotice={setNotice}
            onChange={bills => change({ bills })}
          />
        </div>

        <div className="field flows">
          <h3 className="block-title">One-off costs</h3>
          <p className="field-hint">A roof, a car, a wedding: paid once, on top of your monthly spend. In today’s dollars.</p>
          {extras.costs.map((cost, index) => (
            <FlowRow
              key={index}
              id={`cost-${index}`}
              kind="cost"
              name={cost.name}
              placeholder="Name, such as New roof"
              noteFor={noteFor}
              onNotice={setNotice}
              onName={name => changeCost(index, { name })}
              onRemove={() => change({ costs: extras.costs.filter((_, i) => i !== index) })}
              late={cost.amount > 0 && cost.year > horizonYears ? `Comes after your ${horizonYears}-year horizon, so it doesn’t count yet.` : null}
              boxes={[
                { key: "amount", label: "Amount", value: cost.amount, kind: "money", range: costInput, set: value => changeCost(index, { amount: value }) },
                { key: "from", label: "In year", value: cost.year, kind: "years", range: planYearInput, set: value => changeCost(index, { year: value }) }
              ]}
            />
          ))}
          {extras.costs.length < MAX_COSTS && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => change({ costs: [...extras.costs, { name: "", amount: 0, year: 1 }] })}
            >
              <Plus size={14} aria-hidden="true" />
              Add a one-off cost
            </button>
          )}
        </div>

        <div className="field flows">
          <div className="field-head">
            <h3 className="block-title" id="later-title">Later spending</h3>
            <Segmented
              labelledBy="later-title"
              value={direction}
              onChange={next => {
                if (next === "same") change({ change: null });
                else setLater(Math.abs(later?.percent ?? 20), later?.from ?? startYear, next);
              }}
              options={laterOptions}
            />
          </div>
          <p className="field-hint">Many people spend less as they age. The change lasts for the rest of the plan, and spending still rises with inflation.</p>
          {later && direction !== "same" && (
            <Boxes
              id="later"
              called="Later spending"
              noteFor={noteFor}
              onNotice={setNotice}
              boxes={[
                { key: "amount", label: direction === "less" ? "Less by" : "More by", value: Math.abs(later.percent), kind: "percent", range: changeInput[direction], set: value => setLater(value, later.from, direction) },
                { key: "from", label: "From year", value: later.from, kind: "years", range: changeYearInput, set: value => setLater(Math.abs(later.percent), value, direction) }
              ]}
            />
          )}
          {later && later.from > horizonYears && (
            <p className="field-hint">Comes after your {horizonYears}-year horizon, so it doesn’t count yet.</p>
          )}
        </div>

        <RateField
          id="tax"
          label="Tax rate"
          hint="One overall rate on withdrawals and income. With one, monthly spend is what you spend after tax. Many retirees pay ~5–20% overall."
          value={extras.tax}
          range={taxInput}
          format={tax => `${tax.toFixed(1)}%`}
          clamp={clampTax}
          note={noteFor("tax", extras.tax)}
          onNotice={setNotice}
          onChange={tax => change({ tax })}
        />
        <RateField
          id="fee"
          label="Annual fee"
          hint="Fund and adviser fees, taken from the balance every year. Index funds charge ~0.03–0.2%, an adviser ~1% more."
          value={extras.fee}
          range={feeInput}
          format={fee => `${fee.toFixed(2)}%`}
          clamp={clampFee}
          note={noteFor("fee", extras.fee)}
          onNotice={setNotice}
          onChange={fee => change({ fee })}
        />
      </div>
    </details>
  );
}

interface MonthlyRowsProps {
  id: string;
  kind: "income" | "cost";
  flows: MonthlyFlow[];
  /** How many there can be. */
  most: number;
  horizonYears: number;
  placeholder: string;
  /** What the button to add one says, and what a new one starts as. */
  add: string;
  start: MonthlyFlow;
  noteFor: (key: string, value: number) => string | null;
  onNotice: (notice: Notice) => void;
  onChange: (flows: MonthlyFlow[]) => void;
}

/** Monthly amounts that start and stop, income or costs, with a button to add another. */
function MonthlyRows({ id, kind, flows, most, horizonYears, placeholder, add, start, noteFor, onNotice, onChange }: MonthlyRowsProps) {
  return (
    <>
      {flows.map((flow, index) => {
        const { name, monthly, from, to, rises } = flow;
        const set = (next: Partial<MonthlyFlow>) => onChange(flows.map((item, i) => (i === index ? { ...item, ...next } : item)));
        return (
          <FlowRow
            key={index}
            id={`${id}-${index}`}
            kind={kind}
            name={name}
            placeholder={placeholder}
            noteFor={noteFor}
            onNotice={onNotice}
            onName={next => set({ name: next })}
            onRemove={() => onChange(flows.filter((_, i) => i !== index))}
            late={monthly > 0 && from > horizonYears ? `Starts after your ${horizonYears}-year horizon, so it doesn’t count yet.` : null}
            boxes={[
              { key: "amount", label: "Per month", value: monthly, kind: "money", range: monthlyInput, set: value => set({ monthly: value }) },
              // Moving the first year past the last one takes the last one along.
              { key: "from", label: "From year", value: from, kind: "years", range: planYearInput, set: value => set({ from: value, to: to === null ? null : Math.max(value, to) }) },
              ...(to === null
                ? []
                : [{ key: "to", label: "To year", value: to, kind: "years" as const, range: { ...planYearInput, min: from, low: `year ${from}` }, set: (value: number) => set({ to: value }) }])
            ]}
          >
            <div className="flow-checks">
              <label>
                <input type="checkbox" checked={rises} onChange={event => set({ rises: event.currentTarget.checked })} />
                Rises with inflation
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={to !== null}
                  onChange={event => set({ to: event.currentTarget.checked ? Math.max(from, horizonYears) : null })}
                />
                Stops at some point
              </label>
            </div>
          </FlowRow>
        );
      })}
      {flows.length < most && (
        <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...flows, start])}>
          <Plus size={14} aria-hidden="true" />
          {add}
        </button>
      )}
    </>
  );
}

interface RateFieldProps {
  id: string;
  label: string;
  hint: string;
  value: number;
  range: { min: number; max: number; step: number; low: string; high: string };
  format: (value: number) => string;
  clamp: (value: number) => number;
  note: string | null;
  onNotice: (notice: Notice) => void;
  onChange: (value: number) => void;
}

/** A yearly rate with a box and a slider, like the main inputs. */
function RateField({ id, label, hint, value, range, format, clamp, note, onNotice, onChange }: RateFieldProps) {
  const { min, max, step, low, high } = range;
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        <ValueBox
          {...{ min, max, low, high, value, format, clamp, onChange }}
          kind="percent"
          onNotice={next => onNotice(next && { key: id, ...next })}
          label={`${label}, exact value`}
          describedBy={note ? `${id}-note` : undefined}
        />
      </div>
      <p className="field-hint" id={`${id}-hint`}>{hint}</p>
      <FieldNote id={`${id}-note`} text={note} />
      <input
        id={id}
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        aria-describedby={`${id}-hint`}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={event => onChange(clamp(event.currentTarget.valueAsNumber))}
      />
      <div className="range-limits" aria-hidden="true">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}

interface Box {
  key: string;
  label: string;
  value: number;
  kind: AmountKind;
  range: { min: number; max: number; low: string; high: string };
  set: (value: number) => void;
}

interface BoxesProps {
  id: string;
  /** What the boxes belong to, for screen readers. */
  called: string;
  boxes: Box[];
  noteFor: (key: string, value: number) => string | null;
  onNotice: (notice: Notice) => void;
}

const formats: Record<AmountKind, (value: number) => string> = {
  money: currency,
  years: String,
  percent: value => `${value}%`
};

/** A row of small labelled boxes, with any notes about what was typed below them. */
function Boxes({ id, called, boxes, noteFor, onNotice }: BoxesProps) {
  return (
    <>
      <div className="flow-boxes">
        {boxes.map(({ key, label, value, kind, range, set }) => (
          <label key={key} className={`flow-box flow-${key}`}>
            <span>{label}</span>
            <ValueBox
              {...range}
              value={value}
              kind={kind}
              format={formats[kind]}
              clamp={next => clampWhole(next, range)}
              onChange={set}
              onNotice={next => onNotice(next && { key: `${id}-${key}`, ...next })}
              label={`${called}: ${label.toLowerCase()}`}
              describedBy={noteFor(`${id}-${key}`, value) ? `${id}-${key}-note` : undefined}
            />
          </label>
        ))}
      </div>
      {boxes.map(({ key, value }) => (
        <FieldNote key={key} id={`${id}-${key}-note`} text={noteFor(`${id}-${key}`, value)} />
      ))}
    </>
  );
}

interface FlowRowProps extends Omit<BoxesProps, "called"> {
  kind: "income" | "cost";
  name: string;
  placeholder: string;
  onName: (name: string) => void;
  onRemove: () => void;
  /** Set when it falls after the horizon. */
  late: string | null;
  children?: ReactNode;
}

/** One source of income or one cost: its name, its amounts, and a button to remove it. */
function FlowRow({ kind, name, placeholder, onName, onRemove, late, children, ...boxes }: FlowRowProps) {
  const called = cleanLabel(name) || `this ${kind}`;
  return (
    <div className="flow" role="group" aria-label={cleanLabel(name) || `Unnamed ${kind}`}>
      <div className="flow-head">
        <input
          className="text-input"
          type="text"
          autoComplete="off"
          maxLength={MAX_LABEL_LENGTH}
          placeholder={placeholder}
          aria-label={kind === "income" ? "Income name" : "Cost name"}
          value={name}
          onChange={event => onName(event.currentTarget.value)}
          onBlur={() => onName(cleanLabel(name))}
        />
        <button type="button" className="icon-btn plan-delete" aria-label={`Remove ${called}`} title="Remove" onClick={onRemove}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      <Boxes {...boxes} called={called} />
      {children}
      {late && <p className="field-hint">{late}</p>}
    </div>
  );
}
