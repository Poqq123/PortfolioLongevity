import { useMemo } from "react";
import { X } from "lucide-react";
import { formatSuccess, formatTargetRate, lastsUntil, targetVerdict } from "../lib/format";
import { differences, outcomeOf, yearsShown, type Outcome } from "../lib/outcome";
import { compactMoney, currency, type Basis } from "../lib/projection";
import type { NormalDraws } from "../lib/simulation";
import type { OddsPlan, SavedPlan } from "../lib/storage";
import { toneIcon } from "./toneIcon";

interface Props {
  /** The plan on screen, and how it comes out. */
  current: OddsPlan;
  outcome: Outcome;
  /** The saved plans to put beside it. */
  saved: readonly SavedPlan[];
  draws: NormalDraws;
  basis: Basis;
  /** How many simulated markets the odds come from. */
  paths: number;
  onRemove: (id: string) => void;
}

interface Column {
  id: string | null;
  name: string;
  plan: OddsPlan;
  outcome: Outcome;
}

/** The plan on screen beside saved ones, all in the same simulated markets. */
export function PlanComparison({ current, outcome, saved, draws, basis, paths, onRemove }: Props) {
  const outcomes = useMemo(() => saved.map(({ settings }) => outcomeOf(settings, draws)), [saved, draws]);
  const columns: Column[] = [
    { id: null, name: "On screen", plan: current, outcome },
    ...saved.map((plan, index) => ({ id: plan.id, name: plan.name, plan: plan.settings, outcome: outcomes[index] }))
  ];
  const apart = differences(columns.map(({ plan }) => plan));
  const sameModel = columns.every(({ plan }) => plan.model === current.model);
  const hasAges = columns.some(({ plan }) => plan.ages);

  return (
    <section className="card plans-card" id="plan-comparison" aria-labelledby="plan-comparison-title" tabIndex={-1}>
      <div className="card-head">
        <div>
          <h2 id="plan-comparison-title" tabIndex={-1}>Your plans side by side</h2>
          <p className="card-sub">
            {apart.length > 0
              ? `Every plan faces the same ${paths.toLocaleString("en-US")} ${sameModel ? "simulated markets" : "random draws, each in its own market model"}. The lower rows show only what’s different.`
              : "These are the same plan so far. Change an input in Overview to see the difference."}
          </p>
        </div>
      </div>

      <div className="compare-wrap" tabIndex={0} role="region" aria-label="Your plans side by side (scrollable)">
        <table className="compare-table plans-table">
          <thead>
            <tr>
              <td />
              {columns.map(({ id, name }) => (
                <th key={id ?? "current"} scope="col">
                  <span className="plans-col">
                    <span className="plans-col-name">{name}</span>
                    {id !== null && (
                      <button type="button" className="icon-btn" aria-label={`Stop comparing “${name}”`} title="Stop comparing" onClick={() => onRemove(id)}>
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Duration at target</th>
              {columns.map(({ id, plan, outcome: { lasts, successRate } }) => {
                const { tone } = targetVerdict(successRate,(plan.extras.target??90)/100);
                const Icon = toneIcon[tone];
                return (
                  <td key={id ?? "current"}>
                    <span className={`lasts is-${tone}`}>
                      <Icon size={15} aria-hidden="true" />
                      {lastsUntil(lasts, yearsShown(plan), plan.ages?.you ?? null)}
                    </span>
                  </td>
                );
              })}
            </tr>
            <tr>
              <th scope="row">Target · Reserve today</th>
              {columns.map(({id,plan})=><td key={id??"current"}>{plan.extras.target??90}% · {currency(plan.extras.reserve??0)}</td>)}
            </tr>
            <tr><th scope="row">Funds spending</th>
              {columns.map(({id,outcome})=><td key={id??"current"}>{formatTargetRate(outcome.fundingRate??outcome.successRate)}</td>)}
            </tr>
            <tr>
              <th scope="row">Success rate</th>
              {columns.map(({ id, outcome: { successRate } }) => <td key={id ?? "current"} className="num">{formatTargetRate(successRate)}</td>)}
            </tr>
            {hasAges && (
              <tr>
                <th scope="row">Chance it lasts for life</th>
                {columns.map(({ id, outcome: { lifetime } }) => (
                  <td key={id ?? "current"} className="num">{lifetime === null ? "No age set" : formatSuccess(lifetime)}</td>
                ))}
              </tr>
            )}
            <tr>
              <th scope="row">Monthly spending at target</th>
              {columns.map(({ id, outcome: { successSpend } }) => (
                <td key={id ?? "current"} className="num">{currency(successSpend)}<span className="unit">/mo</span></td>
              ))}
            </tr>
            <tr>
              <th scope="row" title="In the median market: half leave more, and half less">Median at the end, in {basis === "real" ? "today’s" : "future"} dollars</th>
              {columns.map(({ id, outcome: { left } }) => (
                <td key={id ?? "current"} className="num" title={currency(left[basis])}>{compactMoney(left[basis])}</td>
              ))}
            </tr>
          </tbody>
          {apart.length > 0 && (
            <tbody className="plans-apart">
              {apart.map(({ label, values }) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {values.map((value, index) => <td key={columns[index].id ?? "current"} className="num">{value}</td>)}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
    </section>
  );
}
