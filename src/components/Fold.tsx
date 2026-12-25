import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface Props {
  title: string;
  /** What's set or found inside, so it can stay folded. */
  summary: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}

/** One line that unfolds into the rest. What's inside is only drawn while it's open. */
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
        <span className="block-title">{title}</span>
        <span className="more-sub">{summary}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {open && <div className="more-body">{children}</div>}
    </details>
  );
}
