import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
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
  describeYears,
  feeInput,
  MAX_BILLS,
  MAX_COSTS,
  MAX_INCOMES,
  MAX_LABEL_LENGTH,
  monthlyInput,
  planYearInput,
  taxInput,
  type Income,
  type Extras,
  type MonthlyFlow,
  type OneOffCost
} from "../lib/extras";
import { isBenefit } from "../lib/cashflow";
import { fromYear, inYear } from "../lib/format";
import { currency, type AmountKind } from "../lib/projection";
import type { BoxNotice, Notices } from "./notices";
import { Segmented } from "./Segmented";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  extras: Extras;
  horizonYears: number;
  /** How old you are in year 1, to go by ages, or null to go by plan years. */
  age: number | null;
  /** Whether the plan is for two, so that income can depend on who's left. */
  couple: boolean;
  notices: Notices;
  onChange: (extras: Extras) => void;
}

/** Social Security pays in full from this age to anyone born since 1960. */
const FULL_RETIREMENT_AGE = 67;
/** Around when spending tends to fall off. */
const SLOWER_AGE = 75;

/** Ends the note on something that starts after the plan's horizon. */
const afterHorizon = (horizonYears: number, age: number | null) =>
  `${age === null ? `your ${horizonYears}-year plan ends` : `your plan ends at ${age + horizonYears}`}, so it only counts towards how long savings last past that.`;

/** A tax rate and a yearly fee, which most plans leave at zero to start with. */
export function TaxesAndFees({ extras, notices: { noteFor, setNotice }, onChange }: Pick<Props, "extras" | "notices" | "onChange">) {
  return (
    <div className="fields">
      {!extras.taxIncluded&&<RateField
        id="tax"
        label={extras.accounts?"Outside income tax":"Tax rate"}
        hint={extras.accounts?"Withdrawal taxes are set by account.":"One overall rate on withdrawals and income. Enter after-tax spending."}
        value={extras.tax}
        range={taxInput}
        format={tax => `${tax.toFixed(1)}%`}
        clamp={clampTax}
        note={noteFor("tax", extras.tax)}
        onNotice={next => setNotice("tax", next)}
        onChange={tax => onChange({ ...extras, tax })}
      />}
      <RateField
        id="fee"
        label="Annual fee"
        hint="Fund and adviser fees, taken from the balance every year. Index funds charge ~0.03–0.2%, an adviser ~1% more."
        value={extras.fee}
        range={feeInput}
        format={fee => `${fee.toFixed(2)}%`}
        clamp={clampFee}
        note={noteFor("fee", extras.fee)}
        onNotice={next => setNotice("fee", next)}
        onChange={fee => onChange({ ...extras, fee })}
      />
    </div>
  );
}

type ItemKind = "income" | "bill" | "cost" | "later";

/** Everything that can be added to a plan, and what a new one of each starts as. */
const addable: readonly { kind: ItemKind; name: string; note: string }[] = [
  { kind: "income", name: "Income", note: "Pay from work, Social Security, a pension or rent" },
  { kind: "bill", name: "Regular cost", note: "A mortgage, or health insurance until Medicare" },
  { kind: "cost", name: "One-off cost", note: "A roof, a car or a wedding" },
  { kind: "later", name: "Spending changes later", note: "Many people spend less as they age" }
];

const directionOptions = [
  { value: "less", label: "Less", title: "Spending drops from a year you choose" },
  { value: "more", label: "More", title: "Spending goes up from a year you choose" }
] as const;

/** Income and costs: one line for each, which opens to edit it, and a button to add another. */
export function MoneyItems({ extras, horizonYears, age, couple, notices, onChange }: Props) {
  const change = (next: Partial<Extras>) => onChange({ ...extras, ...next });
  const { incomes, bills, costs, change: later } = extras;
  // The one that's open to edit, such as "income-0", and whether there's a choice of what to add.
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const pastEnd = afterHorizon(horizonYears, age);

  // Less spending is where most plans head, so that's what a change starts from: 20% less from your slower
  // years, or without an age in the plan from year 21, or the middle of a shorter plan.
  const slowerYear = age === null ? 0 : SLOWER_AGE - age + 1;
  const startYear = slowerYear >= changeYearInput.min && slowerYear <= horizonYears
    ? slowerYear
    : Math.min(21, Math.max(changeYearInput.min, Math.round(horizonYears / 2) + 1));
  const direction = later && later.percent > 0 ? "more" : "less";
  const setLater = (size: number, from: number, to: "less" | "more") =>
    change({ change: cleanChange({ percent: to === "less" ? -size : size, from }) });

  const full: Record<ItemKind, boolean> = {
    income: incomes.length >= MAX_INCOMES,
    bill: bills.length >= MAX_BILLS,
    cost: costs.length >= MAX_COSTS,
    later: later !== null
  };
  const add = (kind: ItemKind) => {
    const index = { income: incomes, bill: bills, cost: costs, later: [] }[kind].length;
    const id = `${kind}-${index}`;
    // Drawn before going to its amount, so there's an amount to go to.
    flushSync(() => {
      if (kind === "income") {
        change({ incomes: [...incomes, index === 0
          ? { name: "Social Security", monthly: 0, from: age === null ? 1 : Math.max(1, FULL_RETIREMENT_AGE - age + 1), to: null, rises: true }
          : { name: "", monthly: 0, from: 1, to: null, rises: true }] });
      } else if (kind === "bill") {
        change({ bills: [...bills, index === 0
          ? { name: "Mortgage", monthly: 0, from: 1, to: Math.min(10, horizonYears), rises: false }
          : { name: "", monthly: 0, from: 1, to: null, rises: true }] });
      } else if (kind === "cost") {
        change({ costs: [...costs, { name: "", amount: 0, year: 1 }] });
      } else {
        setLater(20, startYear, "less");
      }
      setOpen(id);
      setAdding(false);
    });
    document.getElementById(`${id}-amount`)?.focus();
  };

  /** What every line needs to know about itself. */
  const line = (kind: ItemKind, index: number, remove: Partial<Extras>) => {
    const id = `${kind}-${index}`;
    return {
      id,
      open: open === id,
      onToggle: () => setOpen(open === id ? null : id),
      onRemove: () => {
        setOpen(null);
        // The ones after it move up a place, where they'd get each other's notes.
        notices.clearNotices(kind);
        change(remove);
        addButton.current?.focus();
      },
      notices
    };
  };

  const monthly = (kind: "income" | "bill", flows: MonthlyFlow[], save: (flows: MonthlyFlow[]) => Partial<Extras>) =>
    flows.map((flow, index) => {
      const { name, monthly: amount, from, to, rises } = flow;
      const set = (next: Partial<Income>) => change(save(flows.map((item, i) => (i === index ? { ...item, ...next } : item))));
      return (
        <MoneyItem
          key={`${kind}-${index}`}
          {...line(kind, index, save(flows.filter((_, i) => i !== index)))}
          kind={kind === "income" ? "Income" : "Regular cost"}
          name={name}
          placeholder={kind === "income" ? "Name, such as Pension" : "Name, such as Health insurance"}
          onName={next => set({ name: next })}
          when={`${describeYears(flow, age)}${rises ? ", rises with inflation" : ""}`}
          amount={amount > 0 ? `${kind === "income" ? "+" : "−"}${currency(amount)}/mo` : null}
          help={kind === "income"
            ? (extras.taxIncluded?"Use amounts consistent with the imported tax treatment.":"Enter it before tax. It pays for your spending first, and anything over that is invested.")
              + (!couple ? "" : isBenefit(flow) ? " After one of you dies, only the larger Social Security check keeps coming."
                : " It keeps coming after one of you dies. For a Social Security check, put that in its name.")
            : "Paid every month in these years, on top of your monthly spending."}
          late={amount > 0 && from > horizonYears ? `Starts after ${pastEnd}` : null}
          boxes={[
            { key: "amount", label: "Per month", value: amount, kind: "money", range: monthlyInput, set: value => set({ monthly: value }) },
            // Moving the first year past the last one takes the last one along.
            yearBox(age, "from", from, planYearInput, year => set({ from: year, to: to === null ? null : Math.max(year, to) })),
            ...(to === null ? [] : [yearBox(age, "to", to, { ...planYearInput, min: from }, year => set({ to: year }))])
          ]}
        >
          {kind==="income"&&<div className="tools"><label>Income source<select value={(flow as Income).wage??""} onChange={e=>set({wage:(e.target.value||undefined) as Income["wage"]})}>
            <option value="">Other income · fixed dates</option><option value="fixed">Wages · fixed dates</option><option value="extend">Wages · allow extension</option>
          </select></label></div>}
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
        </MoneyItem>
      );
    });

  return (
    <>
      {monthly("income", incomes, flows => ({ incomes: flows }))}
      {monthly("bill", bills, flows => ({ bills: flows }))}
      {costs.map((cost, index) => {
        const set = (next: Partial<OneOffCost>) => change({ costs: costs.map((item, i) => (i === index ? { ...item, ...next } : item)) });
        return (
          <MoneyItem
            key={`cost-${index}`}
            {...line("cost", index, { costs: costs.filter((_, i) => i !== index) })}
            kind="One-off cost"
            name={cost.name}
            placeholder="Name, such as New roof"
            onName={name => set({ name })}
            when={`once, ${inYear(cost.year, age)}`}
            amount={cost.amount > 0 ? `−${currency(cost.amount)}` : null}
            help="Paid once, on top of your monthly spending. In today’s dollars."
            late={cost.amount > 0 && cost.year > horizonYears ? `Comes after ${pastEnd}` : null}
            boxes={[
              { key: "amount", label: "Amount", value: cost.amount, kind: "money", range: costInput, set: value => set({ amount: value }) },
              yearBox(age, "in", cost.year, planYearInput, year => set({ year }))
            ]}
          />
        );
      })}
      {later && (
        <MoneyItem
          {...line("later", 0, { change: null })}
          kind="Later spending"
          name=""
          when={fromYear(later.from, age)}
          amount={`${Math.abs(later.percent)}% ${direction}`}
          help="The change lasts for the rest of the plan, and spending still rises with inflation."
          late={later.from > horizonYears ? `Comes after ${pastEnd}` : null}
          boxes={[
            { key: "amount", label: direction === "less" ? "Less by" : "More by", value: Math.abs(later.percent), kind: "percent", range: changeInput[direction], set: value => setLater(value, later.from, direction) },
            yearBox(age, "from", later.from, changeYearInput, from => setLater(Math.abs(later.percent), from, direction))
          ]}
        >
          <Segmented
            label="Which way spending changes"
            value={direction}
            onChange={next => setLater(Math.abs(later.percent), later.from, next)}
            options={directionOptions}
          />
        </MoneyItem>
      )}

      <div className="add-money">
        <button ref={addButton} type="button" className="add-btn" aria-expanded={adding} aria-controls="add-choices" onClick={() => setAdding(on => !on)}>
          <Plus size={15} aria-hidden="true" />
          Add income or a cost
        </button>
        <ul id="add-choices" className="target-list" aria-label="What to add" hidden={!adding}>
          {addable.map(({ kind, name, note }) => (
            <li key={kind}>
              <button type="button" className="target add-choice" disabled={full[kind]} onClick={() => add(kind)}>
                <span className="target-text">
                  <span className="target-name">{name}</span>
                  <span className="target-note">{full[kind] ? (kind === "later" ? "Already in your plan" : "That’s as many as a plan can have") : note}</span>
                </span>
                <Plus size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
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
  onNotice: (notice: BoxNotice | null) => void;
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
          {...{ min, max, low, high, value, format, clamp, onNotice, onChange }}
          kind="percent"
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
        onChange={event => {
          // Only what's typed needs explaining.
          onNotice(null);
          onChange(clamp(event.currentTarget.valueAsNumber));
        }}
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

const yearLabels = {
  years: { from: "From year", to: "To year", in: "In year" },
  ages: { from: "From age", to: "Until age", in: "At age" }
} as const;

/**
 * A box for a plan year. Once your age is known it holds that instead: how old you are as the year starts, or for
 * the last year of something, how old you are when it stops.
 */
function yearBox(age: number | null, end: "from" | "to" | "in", year: number, { min, max }: { min: number; max: number }, set: (year: number) => void): Box {
  const offset = age === null ? 0 : end === "to" ? age : age - 1;
  const unit = age === null ? "year" : "age";
  return {
    key: end,
    label: yearLabels[age === null ? "years" : "ages"][end],
    value: year + offset,
    kind: "years",
    range: { min: min + offset, max: max + offset, low: `${unit} ${min + offset}`, high: `${unit} ${max + offset}` },
    set: value => set(value - offset)
  };
}

interface BoxesProps {
  id: string;
  /** What the boxes belong to, for screen readers. */
  called: string;
  boxes: Box[];
  notices: Notices;
}

const formats: Record<AmountKind, (value: number) => string> = {
  money: currency,
  years: String,
  percent: value => `${value}%`
};

/** A row of small labelled boxes, with any notes about what was typed below them. */
function Boxes({ id, called, boxes, notices: { noteFor, setNotice } }: BoxesProps) {
  // The other boxes and your age can move a box's limits. A note that's about the old ones goes with them.
  const noteKey = (key: string, { low, high }: Box["range"]) => `${id}-${key}, ${low} to ${high}`;
  return (
    <>
      <div className="flow-boxes">
        {boxes.map(({ key, label, value, kind, range, set }) => (
          <label key={key} className={`flow-box flow-${key}`}>
            <span>{label}</span>
            <ValueBox
              {...range}
              id={`${id}-${key}`}
              value={value}
              kind={kind}
              format={formats[kind]}
              clamp={next => clampWhole(next, range)}
              onChange={set}
              onNotice={next => setNotice(noteKey(key, range), next)}
              label={`${called}: ${label.toLowerCase()}`}
              describedBy={noteFor(noteKey(key, range), value) ? `${id}-${key}-note` : undefined}
            />
          </label>
        ))}
      </div>
      {boxes.map(({ key, value, range }) => (
        <FieldNote key={key} id={`${id}-${key}-note`} text={noteFor(noteKey(key, range), value)} />
      ))}
    </>
  );
}

interface MoneyItemProps extends Omit<BoxesProps, "called"> {
  /** What it is, which stands in for a name it doesn't have. */
  kind: string;
  name: string;
  /** Left out, like `onName`, for one that can't be named. */
  placeholder?: string;
  onName?: (name: string) => void;
  /** When it's paid, and what it comes to, or null while there's no amount. */
  when: string;
  amount: string | null;
  help: string;
  /** Set when it falls after the horizon. */
  late: string | null;
  open: boolean;
  onToggle: () => void;
  onRemove: () => void;
  children?: ReactNode;
}

/** One income or cost on one line, which opens to edit it. */
function MoneyItem({ id, kind, name, placeholder, onName, when, amount, help, late, open, onToggle, onRemove, children, ...boxes }: MoneyItemProps) {
  const called = cleanLabel(name) || kind;
  return (
    <div className="field item" role="group" aria-label={called}>
      <button type="button" className="item-head" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
        <span className="item-text">
          <span className="item-name">{called}</span>
          <span className="item-when">{when}</span>
        </span>
        <span className={amount === null ? "item-amount is-empty" : "item-amount"}>{amount ?? "Add amount"}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {late && <p className="field-hint">{late}</p>}
      <div id={`${id}-body`} className="item-body" hidden={!open}>
        {onName && (
          <input
            className="text-input"
            type="text"
            autoComplete="off"
            maxLength={MAX_LABEL_LENGTH}
            placeholder={placeholder}
            aria-label={`${kind}: name`}
            value={name}
            onChange={event => onName(event.currentTarget.value)}
            onBlur={() => onName(cleanLabel(name))}
          />
        )}
        <Boxes {...boxes} id={id} called={called} />
        {children}
        <p className="field-hint">{help}</p>
        <button type="button" className="btn btn-outline btn-sm item-remove" onClick={onRemove}>
          <Trash2 size={14} aria-hidden="true" />
          Remove
        </button>
      </div>
    </div>
  );
}
