import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { TriangleAlert } from "lucide-react";
import { parseAmount, type AmountKind } from "../lib/projection";

interface Props {
  value: number;
  /** What the box reads when it isn't being typed in. */
  format: (value: number) => string;
  kind: AmountKind;
  min: number;
  max: number;
  /** The ends of the range as they're written on screen. */
  low: string;
  high: string;
  /** Fits a number that was read onto the range and its steps. */
  clamp: (value: number) => number;
  onChange: (value: number) => void;
  /** Says why the box doesn't show what was typed, or null once there's nothing to explain. */
  onNotice: (notice: { text: string; value: number } | null) => void;
  label: string;
  describedBy?: string;
  id?: string;
}

/** A box that shows a formatted amount and takes a typed one: "$1.5M", "7.5%", "30 years". */
export function ValueBox({ value, format, kind, min, max, low, high, clamp, onChange, onNotice, label, describedBy, id }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelEdit = useRef(false);
  const focusingClick = useRef(false);

  const commit = () => {
    if (!cancelEdit.current && draft !== null && draft.trim() !== "") {
      const typed = `“${draft.trim()}”`;
      const parsed = parseAmount(kind, draft);
      if (parsed === null) {
        onNotice({ value, text: `Couldn’t read ${typed}, so this is still ${format(value)}.` });
      } else {
        const next = clamp(parsed);
        onChange(next);
        if (parsed < min) onNotice({ value: next, text: `${typed} is below the ${low} minimum, so this is set to ${format(next)}.` });
        if (parsed > max) onNotice({ value: next, text: `${typed} is above the ${high} maximum, so this is set to ${format(next)}.` });
      }
    }
    cancelEdit.current = false;
    setDraft(null);
  };

  return (
    <input
      id={id}
      className="field-value"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-describedby={describedBy}
      title={`Type an exact value between ${low} and ${high}`}
      value={draft ?? format(value)}
      onFocus={event => {
        // Swap the formatted text for the raw number, then select it so typing replaces it.
        const field = event.currentTarget;
        onNotice(null);
        flushSync(() => setDraft(String(value)));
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
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelEdit.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** Why a box doesn't show what was typed into it. The empty region stays put so screen readers announce the text. */
export function FieldNote({ id, text }: { id: string; text: string | null }) {
  return (
    <div role="status">
      {text && (
        <p className="field-note" id={id}>
          <TriangleAlert size={13} aria-hidden="true" />
          <span>{text}</span>
        </p>
      )}
    </div>
  );
}
