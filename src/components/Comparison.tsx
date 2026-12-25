import { CircleAlert, CircleCheck } from "lucide-react";
import { compactMoney, currency, type Basis, type FirstWithdrawal, type Guardrails, type ScenarioDefinition } from "../lib/projection";
import { formatLasts, formatRate, formatSuccess, isFullHorizon } from "../lib/format";

export interface StrategyRow {
  key: "custom" | "rule4" | "rule3";
  name: string;
  monthlySpend: number;
  /** When it first draws on the savings, or null when income covers all of its spending. */
  withdrawal: FirstWithdrawal | null;
  fundedMonths: number;
  endingBalance: number;
  /** Share of simulated markets in which this strategy lasts the whole horizon, from 0 to 1. */
  successRate: number;
}

interface Props {
  rows: StrategyRow[];
  horizonYears: number;
  basis: Basis;
  /** The market the Lasts and Ending balance columns assume. */
  scenario: ScenarioDefinition;
  /** The guardrails every strategy follows, or null when spending is fixed. */
  guardrails: Guardrails | null;
  /** How many simulated markets the success rates come from. */
  paths: number;
}

export function Comparison({ rows, horizonYears, basis, scenario, guardrails, paths }: Props) {
  const market = scenario.key === "steady" ? "assume steady returns" : `follow the ${scenario.shortLabel.toLowerCase()} scenario`;
  return (
    <section className="card compare-card" aria-labelledby="compare-title">
      <div className="card-head">
        <div>
          <h2 id="compare-title">Strategy comparison</h2>
          <p className="card-sub">
            {guardrails
              ? `Same markets, same horizon, same guardrails (cuts of up to ${guardrails.maxCut}%). Only the starting spend changes.`
              : "Same markets, same horizon. Only the spending changes."}{" "}
            Lasts and ending balance {market}, in {basis === "real" ? "today’s" : "future"} dollars. Success rate is
            the share of the same {paths.toLocaleString("en-US")} simulated markets that last all {horizonYears} years.
            {rows.some(row => row.withdrawal && row.withdrawal.year > 1) && " Withdrawal rates are for the first year each one draws on your savings."}
          </p>
        </div>
      </div>

      <div className="compare-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">Strategy</th>
              <th scope="col" className="col-wide">{guardrails ? "Starting spend" : "Monthly spend"}</th>
              <th scope="col" className="col-wide">Withdrawal rate</th>
              <th scope="col">Lasts</th>
              <th scope="col">
                <span className="label-wide">Success rate</span>
                <span className="label-narrow">Success</span>
              </th>
              <th scope="col">
                <span className="label-wide">Ending balance</span>
                <span className="label-narrow">Ends with</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const full = isFullHorizon(row.fundedMonths, horizonYears);
              const Icon = full ? CircleCheck : CircleAlert;
              const monthly = currency(Math.round(row.monthlySpend));
              const rate = formatRate(row.withdrawal?.rate ?? 0);
              return (
                <tr key={row.key}>
                  <th scope="row">
                    <span className="strategy">
                      <i className={`key key-${row.key}`} aria-hidden="true" />
                      <span className="strategy-name">{row.name}</span>
                      <span className="strategy-sub">
                        <span>{monthly}/mo</span>
                        <span>{rate} a year</span>
                      </span>
                    </span>
                  </th>
                  <td className="col-wide num">
                    {monthly}
                    <span className="unit">/mo</span>
                  </td>
                  <td className="col-wide num">{rate}</td>
                  <td>
                    <span className={full ? "lasts is-good" : "lasts is-crit"}>
                      <Icon size={15} aria-hidden="true" />
                      {formatLasts(row.fundedMonths, horizonYears)}
                    </span>
                  </td>
                  <td className="num">
                    <span className="success">
                      <span className="success-meter" aria-hidden="true">
                        <span className={`success-fill fill-${row.key}`} style={{ width: `${row.successRate * 100}%` }} />
                      </span>
                      {formatSuccess(row.successRate)}
                    </span>
                  </td>
                  <td className="ending" title={currency(row.endingBalance)}>{compactMoney(row.endingBalance)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
