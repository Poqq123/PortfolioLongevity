import { compactMoney, currency, type Basis, type FirstWithdrawal, type Guardrails, type ScenarioDefinition } from "../lib/projection";
import { formatRate, formatSuccess, lastsUntil, successVerdict } from "../lib/format";
import { toneIcon } from "./toneIcon";

export interface StrategyRow {
  key: "custom" | "rule4" | "rule3";
  name: string;
  monthlySpend: number;
  /** When it first draws on the savings, or null when income covers all of its spending. */
  withdrawal: FirstWithdrawal | null;
  /** How long it lasts, and what it ends with, on the scenario's single fixed path through the markets. */
  fundedMonths: number;
  endingBalance: number;
  /** The longest it lasts in at least 9 in 10 simulated markets, in months. */
  lasts: number;
  /** Share of simulated markets in which this strategy lasts the whole horizon, from 0 to 1. */
  successRate: number;
}

interface Props {
  rows: StrategyRow[];
  horizonYears: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  basis: Basis;
  /** The market the ending balances assume. */
  scenario: ScenarioDefinition;
  /** The guardrails every strategy follows, or null when spending is fixed. */
  guardrails: Guardrails | null;
  /** How many simulated markets the success rates come from. */
  paths: number;
}

export function Comparison({ rows, horizonYears, age, basis, scenario, guardrails, paths }: Props) {
  const market = scenario.key === "steady" ? "assumes steady returns" : `follows the ${scenario.shortLabel.toLowerCase()} scenario`;
  return (
    <section className="card compare-card" aria-labelledby="compare-title">
      <div className="card-head">
        <div>
          <h2 id="compare-title">Strategy comparison</h2>
          <p className="card-sub">
            {guardrails
              ? `Same markets, same horizon, same guardrails (cuts of up to ${guardrails.maxCut}%). Only the starting spend changes.`
              : "Same markets, same horizon. Only the spending changes."}{" "}
            Lasts is how long the money holds out in at least 9 of 10 of the same {paths.toLocaleString("en-US")} simulated
            markets, and success rate is the share of them that last all {horizonYears} years. Ending balance {market}, in{" "}
            {basis === "real" ? "today’s" : "future"} dollars.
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
              const { tone } = successVerdict(row.successRate);
              const Icon = toneIcon[tone];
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
                    <span className={`lasts is-${tone}`}>
                      <Icon size={15} aria-hidden="true" />
                      {lastsUntil(row.lasts, horizonYears, age)}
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
