import { useState, type CSSProperties } from "react";
import { ChevronDown } from "lucide-react";
import { clampFee, describeExtras, feeInput, type Extras } from "../lib/extras";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  extras: Extras;
  onChange: (extras: Extras) => void;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The optional parts of a plan, folded away until someone wants them. */
export function MoreInputs({ extras, onChange }: Props) {
  const inUse = describeExtras(extras);
  const [open, setOpen] = useState(inUse.length > 0);
  // Why a box doesn't show what was typed into it, until that input changes or is edited again.
  const [notice, setNotice] = useState<{ key: string; text: string; value: number } | null>(null);
  const noteFor = (key: string, value: number) => (notice?.key === key && notice.value === value ? notice.text : null);
  const change = (next: Partial<Extras>) => {
    setNotice(null);
    onChange({ ...extras, ...next });
  };

  const formatFee = (fee: number) => `${fee.toFixed(2)}%`;
  const feeNote = noteFor("fee", extras.fee);

  return (
    <details className="more" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <span className="block-title">Fees</span>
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
      </div>
    </details>
  );
}
