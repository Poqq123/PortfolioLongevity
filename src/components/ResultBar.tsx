import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { formatSuccess, lastsUntil, successVerdict } from "../lib/format";
import { toneIcon } from "./toneIcon";

interface Props {
  successRate: number;
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months. */
  lasts: number;
  horizonYears: number;
  age: number | null;
  /** The id of the answer this stands in for while it's out of view. */
  answerId: string;
  onShowAnswer: () => void;
}

/** The answer in a slim bar at the bottom of a one-column page, while the answer itself is scrolled away. */
export function ResultBar({ successRate, lasts, horizonYears, age, answerId, onShowAnswer }: Props) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const answer = document.getElementById(answerId);
    if (!answer) return;
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting));
    observer.observe(answer);
    return () => observer.disconnect();
  }, [answerId]);

  const verdict = successVerdict(successRate);
  const Icon = toneIcon[verdict.tone];
  return (
    <button type="button" className={`result-bar is-${verdict.tone}${away ? " is-shown" : ""}`} onClick={onShowAnswer}>
      <Icon size={16} aria-hidden="true" />
      <b>{formatSuccess(successRate)} · {verdict.label}</b>
      <span>Lasts {lastsUntil(lasts, horizonYears, age)}</span>
      <ArrowUp size={15} aria-hidden="true" />
      <span className="sr-only">Go to the full result</span>
    </button>
  );
}
