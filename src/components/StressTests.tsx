import { useDeferredValue, useMemo } from "react";
import { Check, RefreshCw } from "lucide-react";
import { formatLasts, formatTargetRate } from "../lib/format";
import { modelDefinition } from "../lib/models";
import { yearsShown } from "../lib/outcome";
import { scenarioNames, type OutlookSummary } from "../lib/outlook";
import { scenarios, type Guardrails, type ScenarioKey } from "../lib/projection";
import { lastsOn, runSimulation, simulateMarkets, type NormalDraws } from "../lib/simulation";
import type { PlanSettings } from "../lib/storage";

interface Props {
  plan: PlanSettings;
  draws: NormalDraws;
  guardrails: Guardrails | null;
  successRate: number;
  lasts: number;
  summary: OutlookSummary;
  onSelect: (key: ScenarioKey) => void;
  onRedraw: () => void;
}

/** Only the selected scenario needs a balance history, spending search and lifetime estimate. */
export function StressTests({ plan, draws, guardrails, successRate, lasts, summary, onSelect, onRedraw }: Props) {
  const { scenario, values, extras, model } = plan;
  // The dollar basis never enters this request. During an edit, hide older rates until the
  // deferred comparison catches up. Never put the previous plan's rates next to the new result.
  const shown = yearsShown(plan);
  const request = useMemo(() => ({ values, scenario, draws, extras, model, guardrails, shown }),
    [values, scenario, draws, extras, model, guardrails, shown]);
  const deferred = useDeferredValue(request);
  const { rate, volatility, inflation, years, portfolio, spend } = deferred.values;
  const markets = useMemo(() => scenarios.filter(test => test.key !== deferred.scenario).map(({ key }) => ({
    key,
    // The base plan's duration is shown beside the selected test's, so its markets run past the plan's end as well.
    paths: simulateMarkets(deferred.draws, { rate, volatility, inflation, years: key === "steady" ? deferred.shown : years }, key,
      deferred.extras, years, deferred.model)
  })), [deferred.scenario, deferred.draws, deferred.extras, deferred.model, deferred.shown, rate, volatility, inflation, years]);
  const alternatives = useMemo(() => new Map(markets.map(({ key, paths }) => {
    const run = runSimulation(paths, portfolio, spend, { guardrails: deferred.guardrails });
    return [key, { rate: run.successRate, lasts: key === "steady" ? lastsOn(run, paths.target??0.9) : 0 }];
  })), [markets, portfolio, spend, deferred.guardrails]);

  const pending = request !== deferred;
  const base = pending ? undefined : alternatives.get("steady");
  const delta = base ? Math.round((successRate - base.rate) * 1000) / 10 : 0;
  const active = scenarios.find(test => test.key === scenario);
  return (
    <div className="stress">
      <div className="stress-heading">
        <h3 id="stress-caption">Stress test</h3>
        <span>{pending ? "Updating scenarios…" : `Chance of success · ${summary.horizon}`}</span>
      </div>
      <div className="scenarios" role="group" aria-labelledby="stress-caption" aria-busy={pending}>
        {scenarios.map(({ key, label }) => {
          const selected = key === scenario;
          const odds = selected ? successRate : pending ? undefined : alternatives.get(key)?.rate;
          return (
            <button key={key} type="button" aria-pressed={selected} title={key === "steady" ? "No stress test applied" : label} onClick={() => onSelect(key)}>
              <span>{scenarioNames[key]}</span>
              <b>{odds === undefined ? "…" : formatTargetRate(odds)}</b>
              {selected && <Check size={18} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {scenario !== "steady" && active && (
        <p className="explanation" role="status">
          <b>{active.label}.</b>{" "}
          {base && (delta === 0 ? "The success rate is unchanged." :
            `${Math.abs(delta)} percentage point${Math.abs(delta) === 1 ? "" : "s"} ${delta > 0 ? "above" : "below"} the base plan.`)}
          {base && base.lasts > lasts && ` The duration in at least ${extras.target??90}% of simulations drops from ${formatLasts(base.lasts, shown)} to ${formatLasts(lasts, shown)}.`}
        </p>
      )}
      <div className="chart-foot">
        <span>Same {draws.paths.toLocaleString("en-US")} draws for all tests · {values.volatility}% volatility · {modelDefinition(model).label}</span>
        <button type="button" onClick={onRedraw} title="Simulate a new set of markets">
          <RefreshCw size={15} aria-hidden="true" />New draw
        </button>
      </div>
    </div>
  );
}
