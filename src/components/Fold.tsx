import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface Props {
  title: string;
  /** What's set inside, so it can stay folded. */
  summary: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}

/** A part of the inputs that's folded away until someone wants it. */
export function Fold({ title, summary, onToggle, children }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="more"
      open={open}
      onToggle={event => {
        setOpen(event.currentTarget.open);
        onToggle?.(event.currentTarget.open);
      }}
    >
      <summary>
        <span>
          <span className="block-title">{title}</span>
          <span className="more-sub">{summary}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}
