import { useEffect, useState } from "react";
import { ArrowRight, Check, Undo2 } from "lucide-react";
import { formatSuccess } from "../lib/format";
import { scenarios } from "../lib/projection";
import type { NormalDraws } from "../lib/simulation";
import { sameOdds, type OddsPlan } from "../lib/storage";
import { findWays, type Way } from "../lib/ways";

interface Props {
  /** The plan to improve: the one on screen, or while a way is being tried, the one from before it. */
  plan: OddsPlan;
  /** Whether that plan falls short of 90%. */
  fallsShort: boolean;
  draws: NormalDraws;
  /** The way that's being tried, or null. */
  trying: Way["key"] | null;
  onTry: (key: Way["key"], plan: OddsPlan) => void;
  onUndo: () => void;
}

/** How long a plan has to stay put before its ways are worked out, in milliseconds, so dragging a slider stays smooth. */
const PAUSE = 250;

export function Ways({ plan, fallsShort, draws, trying, onTry, onUndo }: Props) {
  // Keep the destination available while recalculating, without offering the previous plan’s options.
  const [found, setFound] = useState(() => ({ plan, draws, ways: fallsShort ? findWays(plan, draws) : [] }));
  const settled = found.draws === draws && sameOdds(found.plan, plan);
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setFound({ plan, draws, ways: fallsShort ? findWays(plan, draws) : [] }), PAUSE);
    return () => window.clearTimeout(timer);
  }, [settled, plan, fallsShort, draws]);

  if (!fallsShort) return null;
  const { values: { years }, ages, scenario } = plan;
  const stress = scenarios.find(({ key }) => key === scenario && key !== "steady");

  return (
    <section id="ways" tabIndex={-1} className="card ways-card" aria-labelledby="ways-title" aria-busy={!settled}>
      <div className="card-head">
        <div>
          <h2 id="ways-title">Ways to reach 90%</h2>
          <p className="card-sub">
            The smallest change of each kind that makes your money last {ages ? `until you’re ${ages.you + years}` : `all ${years} years`} in
            9 of 10 simulated markets{stress && ` with the ${stress.shortLabel.toLowerCase()} scenario`}. Pick one to try it, and again to undo it.
          </p>
        </div>
      </div>
      {!settled ? <p className="ways-pending">Updating options…</p> : (
        <ul className="target-list way-list">
          {found.ways.map(({ key, name, note, change }) => {
            const isTried = key === trying;
            const text = (
              <span className="target-text">
                <span className="target-name">{name}</span>
                <span className="target-note">{note}</span>
              </span>
            );
            return (
              <li key={key}>
                {change ? (
                  <button
                    type="button"
                    className={isTried ? "target is-current" : "target"}
                    onClick={() => (isTried ? onUndo() : onTry(key, change.plan))}
                  >
                    {text}
                    <span className="target-figures">
                      <span className="target-amount">{change.figure}</span>
                      {isTried ? (
                        <span className="way-undo"><Undo2 size={12} aria-hidden="true" />Undo</span>
                      ) : (
                        <span className="target-odds tone-good">{formatSuccess(change.successRate)} success</span>
                      )}
                    </span>
                    {isTried ? <Check size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                  </button>
                ) : (
                  <div className="way-none">{text}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
