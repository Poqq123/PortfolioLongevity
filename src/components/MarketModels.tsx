import { useDeferredValue, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatSuccess, lastsUntil, successVerdict } from "../lib/format";
import { modelDefinition, MODELS, RECOMMENDED_MODEL, type MarketModel } from "../lib/models";
import { modelOutcomes } from "../lib/outcome";
import type { NormalDraws } from "../lib/simulation";
import type { OddsPlan } from "../lib/storage";

interface Props {
  plan: OddsPlan;
  draws: NormalDraws;
  onChange: (model: MarketModel) => void;
}

/** The foldable choice of how markets are simulated, with what each model says about the plan on screen. */
export function MarketModels({ plan, draws, onChange }: Props) {
  const [open, setOpen] = useState(false);
  // The other models only have to be run while they're shown, and can trail a moving slider.
  const shown = useDeferredValue(plan);
  const outcomes = useMemo(() => (open ? modelOutcomes(shown, draws) : null), [open, shown, draws]);
  const { model, extras } = plan;
  const recommended = model === RECOMMENDED_MODEL;
  const fixed = extras.incomes.find(({ monthly, rises }) => monthly > 0 && !rises);

  return (
    <details className="more" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span>
          <span className="block-title">Market model</span>
          <span className="more-sub">
            {modelDefinition(model).label}
            {recommended ? " · Recommended" : ` · We recommend “${modelDefinition(RECOMMENDED_MODEL).label}”`}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <fieldset className="models">
        <legend className="field-hint">How the simulated markets are made. The figures show how your plan does in each.</legend>
        <div className="target-list">
          {MODELS.map(({ key, label, summary }) => {
            const outcome = outcomes?.[key];
            return (
              <label key={key} className={key === model ? "model is-current" : "model"}>
                <input type="radio" name="market-model" value={key} checked={key === model} onChange={() => onChange(key)} />
                <span className="target-text">
                  <span className="target-name">
                    {label}
                    {key === RECOMMENDED_MODEL && <span className="model-badge">Recommended</span>}
                  </span>
                  <span className="target-note">{summary}</span>
                  {outcome && (
                    <span className="model-outcome">
                      <b className={`tone-${successVerdict(outcome.successRate).tone}`}>{formatSuccess(outcome.successRate)} success</b>
                      {" · "}9 in 10 last {lastsUntil(outcome.lasts, shown.values.years, shown.ages?.you ?? null)}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        <p className="field-hint">
          <b>Why we recommend it:</b> rising prices are a real risk to savings that have to last, and the steady model leaves it out. Real history
          includes it, but leans on one country that did unusually well. “{modelDefinition(RECOMMENDED_MODEL).label}” is usually the most cautious of the three.
          {fixed && ` It matters more for you, because ${fixed.name ? `your ${fixed.name}` : "some of your income"} doesn’t rise with inflation.`}
        </p>
      </fieldset>
    </details>
  );
}
