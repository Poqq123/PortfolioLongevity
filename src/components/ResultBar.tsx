import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import type { OutlookSummary } from "../lib/outlook";

interface Props {
  summary: OutlookSummary;
  onShowAnswer: () => void;
}

/** Keep the selected test and horizon in view while editing a one-column plan. */
export function ResultBar({ summary, onShowAnswer }: Props) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const answer = document.getElementById("outlook-title");
    if (!answer) return;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(answer);
    return () => observer.disconnect();
  }, []);

  return (
    <button type="button" className="result-bar" hidden={!away} onClick={onShowAnswer}>
      <b>{summary.percent} {summary.horizon}</b>
      <span>{summary.scenario}</span>
      <ChevronUp size={18} aria-hidden="true" />
      <span className="sr-only">Go to the full result</span>
    </button>
  );
}
