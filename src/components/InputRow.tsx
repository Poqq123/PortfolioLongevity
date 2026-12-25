import { useState, type ReactNode } from "react";
import { FieldNote } from "./ValueBox";

interface Props {
  /** The id of what the label belongs to. The help is `${id}-hint` and the note is `${id}-note`. */
  id: string;
  label: string;
  /** What the "?" beside the label unfolds. */
  help: string;
  /** Why the box doesn't show what was typed. */
  note: string | null;
  box: ReactNode;
  /** A slider, below the box. */
  children?: ReactNode;
}

/** One input on one line, with its help tucked behind a "?". */
export function InputRow({ id, label, help, note, box, children }: Props) {
  const [helping, setHelping] = useState(false);
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-name">
          <label htmlFor={id}>{label}</label>
          <button
            type="button"
            className="help-btn"
            aria-label={`About ${label.toLowerCase()}`}
            aria-expanded={helping}
            aria-controls={`${id}-hint`}
            onClick={() => setHelping(on => !on)}
          >
            ?
          </button>
        </span>
        {box}
      </div>
      {/* Still read out with the input while it's hidden. */}
      <p className="field-hint" id={`${id}-hint`} hidden={!helping}>{help}</p>
      <FieldNote id={`${id}-note`} text={note} />
      {children}
    </div>
  );
}
