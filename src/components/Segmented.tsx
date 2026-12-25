import type { ReactNode } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

interface Props<T extends string> {
  options: readonly SegmentedOption<T>[];
  /** The pressed option, or null when none of them applies. */
  value: T | null;
  onChange: (value: T) => void;
  label?: string;
  labelledBy?: string;
  className?: string;
}

/** A row of mutually exclusive toggle buttons, at most one of them pressed. */
export function Segmented<T extends string>({ options, value, onChange, label, labelledBy, className }: Props<T>) {
  return (
    <div
      className={className ? `segmented ${className}` : "segmented"}
      role="group"
      aria-label={label}
      aria-labelledby={labelledBy}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
