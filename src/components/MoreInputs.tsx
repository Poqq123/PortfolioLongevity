import { useState, type CSSProperties } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import {
  clampFee,
  clampWhole,
  cleanIncome,
  cleanLabel,
  describeExtras,
  feeInput,
  incomeInput,
  MAX_INCOMES,
  MAX_LABEL_LENGTH,
  planYearInput,
  type Extras,
  type Income
} from "../lib/extras";
import { currency } from "../lib/projection";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  extras: Extras;
  horizonYears: number;
  onChange: (extras: Extras) => void;
}

type Notice = { key: string; text: string; value: number } | null;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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

  const changeIncome = (index: number, next: Partial<Income>) =>
    change({ incomes: extras.incomes.map((income, i) => (i === index ? { ...income, ...next } : income)) });

  const formatFee = (fee: number) => `${fee.toFixed(2)}%`;
  const feeNote = noteFor("fee", extras.fee);

  return (
    <details className="more" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <span className="block-title">Income and fees</span>
          <span className="more-sub">{inUse.length > 0 ? capitalize(inUse.join(" · ")) : "None added"}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="more-body fields">
        <div className="field">
          <div className="field-head">
            <label htmlFor="fee">Annual fee</label>
            <ValueBox
              {...feeInput}
              value={extras.fee}
              format={formatFee}
              kind="percent"
              clamp={clampFee}
              onChange={fee => change({ fee })}
              onNotice={next => setNotice(next && { key: "fee", ...next })}
              label="Annual fee, exact value"
              describedBy={feeNote ? "fee-note" : undefined}
            />
          </div>
          <p className="field-hint" id="fee-hint">
            Fund and adviser fees, taken from the balance every year. Index funds charge ~0.03–0.2%, an adviser ~1% more.
          </p>
          <FieldNote id="fee-note" text={feeNote} />
          <input
            id="fee"
            className="range"
            type="range"
            min={feeInput.min}
            max={feeInput.max}
            step={feeInput.step}
            value={extras.fee}
            aria-valuetext={formatFee(extras.fee)}
            aria-describedby="fee-hint"
            style={{ "--fill": `${(extras.fee / feeInput.max) * 100}%` } as CSSProperties}
            onChange={event => change({ fee: clampFee(event.currentTarget.valueAsNumber) })}
          />
          <div className="range-limits" aria-hidden="true">
            <span>{feeInput.low}</span>
            <span>{feeInput.high}</span>
          </div>
        </div>

        <div className="field flows">
          <h3 className="block-title">Income</h3>
          <p className="field-hint">
            Social Security, a pension, rent or part-time work. It pays for your spending first, and anything over that is invested.
          </p>
          {extras.incomes.map((income, index) => (
            <IncomeRow
              key={index}
              id={`income-${index}`}
              income={income}
              horizonYears={horizonYears}
              noteFor={noteFor}
              onNotice={setNotice}
              onChange={next => changeIncome(index, next)}
              onRemove={() => change({ incomes: extras.incomes.filter((_, i) => i !== index) })}
            />
          ))}
          {extras.incomes.length < MAX_INCOMES && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() =>
                change({
                  incomes: [
                    ...extras.incomes,
                    { name: extras.incomes.length === 0 ? "Social Security" : "", monthly: 0, from: 1, to: null, rises: true }
                  ]
                })
              }
            >
              <Plus size={14} aria-hidden="true" />
              Add income
            </button>
          )}
        </div>
      </div>
    </details>
  );
}

interface IncomeRowProps {
  id: string;
  income: Income;
  horizonYears: number;
  noteFor: (key: string, value: number) => string | null;
  onNotice: (notice: Notice) => void;
  onChange: (next: Partial<Income>) => void;
  onRemove: () => void;
}

/** One source of income: its name, what it pays, and the plan years it pays in. */
function IncomeRow({ id, income, horizonYears, noteFor, onNotice, onChange, onRemove }: IncomeRowProps) {
  const { name, monthly, from, to, rises } = income;
  const called = cleanLabel(name) || "this income";
  const last = to ?? Math.max(from, horizonYears);
  const boxes = [
    { key: "monthly", label: "Per month", value: monthly, kind: "money", format: currency, range: incomeInput, set: (value: number) => onChange({ monthly: value }) },
    // Moving the first year past the last one takes the last one along.
    { key: "from", label: "From year", value: from, kind: "years", format: String, range: planYearInput, set: (value: number) => onChange(cleanIncome({ ...income, from: value })) },
    ...(to === null
      ? []
      : [{ key: "to", label: "To year", value: last, kind: "years", format: String, range: { ...planYearInput, min: from, low: `year ${from}` }, set: (value: number) => onChange({ to: value }) } as const])
  ] as const;

  return (
    <div className="flow" role="group" aria-label={`Income: ${cleanLabel(name) || "unnamed"}`}>
      <div className="flow-head">
        <input
          className="text-input"
          type="text"
          autoComplete="off"
          maxLength={MAX_LABEL_LENGTH}
          placeholder="Name, such as Pension"
          aria-label="Income name"
          value={name}
          onChange={event => onChange({ name: event.currentTarget.value })}
          onBlur={() => onChange({ name: cleanLabel(name) })}
        />
        <button type="button" className="icon-btn plan-delete" aria-label={`Remove ${called}`} title="Remove" onClick={onRemove}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="flow-boxes">
        {boxes.map(({ key, label, value, kind, format, range, set }) => {
          const note = noteFor(`${id}-${key}`, value);
          return (
            <label key={key} className={`flow-box flow-${key}`}>
              <span>{label}</span>
              <ValueBox
                {...range}
                value={value}
                kind={kind}
                format={format}
                clamp={next => clampWhole(next, range)}
                onChange={set}
                onNotice={next => onNotice(next && { key: `${id}-${key}`, ...next })}
                label={`${called}: ${label.toLowerCase()}`}
                describedBy={note ? `${id}-${key}-note` : undefined}
              />
            </label>
          );
        })}
      </div>
      {boxes.map(({ key, value }) => (
        <FieldNote key={key} id={`${id}-${key}-note`} text={noteFor(`${id}-${key}`, value)} />
      ))}
      <div className="flow-checks">
        <label>
          <input type="checkbox" checked={rises} onChange={event => onChange({ rises: event.currentTarget.checked })} />
          Rises with inflation
        </label>
        <label>
          <input type="checkbox" checked={to !== null} onChange={event => onChange({ to: event.currentTarget.checked ? last : null })} />
          Stops at some point
        </label>
      </div>
      {from > horizonYears && monthly > 0 && (
        <p className="field-hint">Starts after your {horizonYears}-year horizon, so it doesn’t count yet.</p>
      )}
    </div>
  );
}
