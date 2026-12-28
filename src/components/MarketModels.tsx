import { useDeferredValue, useMemo, useState } from "react";
import { formatTargetRate, lastsUntil, targetVerdict } from "../lib/format";
import { modelDefinition, MODELS, RECOMMENDED_MODEL, type MarketModel } from "../lib/models";
import { modelOutcomes, yearsShown } from "../lib/outcome";
import type { NormalDraws } from "../lib/simulation";
import type { OddsPlan } from "../lib/storage";
import { Fold } from "./Fold";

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
  const pending = shown !== plan;
  const outcomes = useMemo(() => (open && !pending ? modelOutcomes(shown, draws) : null), [open, pending, shown, draws]);
  const { model, extras } = plan;
  const recommended = model === RECOMMENDED_MODEL;
  const fixed = extras.incomes.find(({ monthly, rises }) => monthly > 0 && !rises);

  return (
    <Fold
      title="Market model"
      summary={recommended ? "Recommended" : modelDefinition(model).label}
      onToggle={setOpen}
    >
      <fieldset className="models" aria-busy={pending}>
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
                      <b className={`tone-${targetVerdict(outcome.successRate,(shown.extras.target??90)/100).tone}`}>{formatTargetRate(outcome.successRate)} success</b>
                      {" · "}At least {shown.extras.target??90}% last {lastsUntil(outcome.lasts, yearsShown(shown), shown.ages?.you ?? null)}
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
    </Fold>
  );
}
