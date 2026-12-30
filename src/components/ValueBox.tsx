import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { TriangleAlert } from "lucide-react";
import { afterClick } from "../lib/clicks";
import { parseAmount, parseWithin, type AmountKind } from "../lib/projection";
import type { BoxNotice } from "./notices";

interface Props {
  /** Null while an optional box is empty. */
  value: number | null;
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
  /** How far apart those steps are, as it's written on screen. Set when they're wide enough that moving to one needs explaining. */
  step?: string;
  onChange: (value: number) => void;
  /** Set for a box that can be left empty: runs when what's in it is deleted. */
  onClear?: () => void;
  /** Set to follow along: gets the text as it's typed, then null once the box is left. */
  onDraft?: (text: string | null) => void;
  /** Says why the box doesn't show what was typed, or null once there's nothing to explain. */
  onNotice: (notice: BoxNotice | null) => void;
  label: string;
  /** What an empty box reads. */
  placeholder?: string;
  describedBy?: string;
  id?: string;
  disabled?: boolean;
  /** Set when the form the box is in can't be sent while it's empty. */
  required?: boolean;
}

/** A box that shows a formatted amount and takes a typed one: "$1.5M", "7.5%", "30 years". */
export function ValueBox({ value, format, kind, min, max, low, high, clamp, step, onChange, onClear, onDraft, onNotice, label, placeholder, describedBy, id, disabled, required }: Props) {
  const [focused, setFocused] = useState(false);
  // What's been typed since the box was entered, or null if nothing has: only passing through it changes nothing.
  const [edit, setEdit] = useState<{ text: string; over: number | null } | null>(null);
  // Once a slider has moved the amount it was typed over, the slider has the last word.
  const draft = edit?.over === value ? edit.text : null;
  const cancelEdit = useRef(false);
  // Whether leaving the box now keeps what was typed, so a form isn't sent with another amount in its place.
  const keeps = draft === null || (draft.trim() === "" ? value === null || !!onClear : parseWithin(kind, draft, { min, max }) !== null);

  const commit = () => {
    if (!cancelEdit.current && draft?.trim() === "" && value !== null) onClear?.();
    if (!cancelEdit.current && draft !== null && draft.trim() !== "") {
      const typed = `“${draft.trim()}”`;
      const parsed = parseAmount(kind, draft);
      if (parsed === null) {
        onNotice({ value, text: `Couldn’t read ${typed}, so this is still ${value === null ? "empty" : format(value)}.` });
      } else {
        const next = clamp(parsed);
        onChange(next);
        if (parsed < min) onNotice({ value: next, text: `${typed} is below the ${low} minimum, so this is set to ${format(next)}.` });
        if (parsed > max) onNotice({ value: next, text: `${typed} is above the ${high} maximum, so this is set to ${format(next)}.` });
        if (step && next !== parsed && parsed >= min && parsed <= max) onNotice({ value: next, text: `This goes in steps of ${step}, so ${typed} is set to ${format(next)}.` });
      }
    }
    cancelEdit.current = false;
    onDraft?.(null);
    setEdit(null);
    setFocused(false);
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
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      value={draft ?? (value === null ? "" : focused ? String(value) : format(value))}
      onFocus={event => {
        // Swap the formatted text for the raw number, then select it so typing replaces it.
        const field = event.currentTarget;
        flushSync(() => setFocused(true));
        field.select();
      }}
      onMouseDown={event => {
        const field = event.currentTarget;
        if (event.button !== 0 || document.activeElement === field) return;
        // The click that focuses the field shouldn't leave a caret in it instead of that selection. As it ends, what
        // was typed in the last field can also change what this one reads.
        window.addEventListener("mouseup", end => {
          end.preventDefault();
          if (document.activeElement === field) field.select();
        }, { once: true });
      }}
      onChange={event => {
        const text = event.currentTarget.value;
        onNotice(null);
        onDraft?.(text);
        setEdit({ text, over: value });
      }}
      // What was typed can move the page, such as by adding a row. A click on something else, which ends the edit, goes first.
      onBlur={() => afterClick(commit)}
      onKeyDown={event => {
        if (event.key === "Enter") {
          const field = event.currentTarget;
          // Enter also sends the form a box is in, which the browser won't do by itself once the box has been left. The
          // form has to have the new amount by then.
          if (field.form && keeps) {
            flushSync(() => field.blur());
            field.form.requestSubmit();
          } else {
            field.blur();
          }
        }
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
