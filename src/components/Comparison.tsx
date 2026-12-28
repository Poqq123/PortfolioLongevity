import { currency, shortMoney, type Basis, type FirstWithdrawal, type Guardrails } from "../lib/projection";
import { formatRate, formatTargetRate, lastsUntil, targetVerdict } from "../lib/format";
import { toneIcon } from "./toneIcon";

export interface StrategyRow {
  key: "custom" | "rule4" | "rule3";
  name: string;
  monthlySpend: number;
  /** When it first draws on the savings, or null when income covers all of its spending. */
  withdrawal: FirstWithdrawal | null;
  /** What's left at the horizon in the median simulated market. */
  endingBalance: number;
  /** The longest it lasts in at least 9 in 10 simulated markets, in months. */
  lasts: number;
  /** Share of simulated markets in which this strategy lasts the whole horizon, from 0 to 1. */
  successRate: number;
}

interface Props {
  target?:number;
  rows: StrategyRow[];
  horizonYears: number;
  /** The years durations are told over, past the horizon. */
  shownYears: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  basis: Basis;
  /** The guardrails every strategy follows, or null when spending is fixed. */
  guardrails: Guardrails | null;
}

/** The plan beside the 4% and 3% rules, in the same simulated markets. */
export function Comparison({ target=90, rows, horizonYears, shownYears, age, basis, guardrails }: Props) {
  return (
    <>
      <p className="more-text">
        {guardrails
          ? `The same markets, years and guardrails (cuts of up to ${guardrails.maxCut}%). Only the starting spending changes.`
          : "The same markets and years. Only the spending changes."}{" "}
        “Lasts” shows the duration in at least {target}% of simulations, which can go past the end of your plan. Success is the share that fund all {horizonYears} years and meet any reserve.
        The median is the middle ending balance in {basis === "real" ? "today’s" : "future"} dollars.
        {rows.some(row => row.withdrawal && row.withdrawal.year > 1) && " Withdrawal rates are for the first year each one draws on your savings."}
      </p>
      <div className="compare-wrap" tabIndex={0} role="region" aria-label="Spending rules (scrollable)">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col" className="col-wide">{guardrails ? "Starting spending" : "Monthly spending"}</th>
              <th scope="col" className="col-wide">Withdrawal rate</th>
              <th scope="col">Lasts</th>
              <th scope="col">
                <span className="label-wide">Success rate</span>
                <span className="label-narrow">Success</span>
              </th>
              <th scope="col">
                <span className="label-wide">Median left</span>
                <span className="label-narrow">Left</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const { tone } = targetVerdict(row.successRate,target/100);
              const Icon = toneIcon[tone];
              const monthly = currency(Math.round(row.monthlySpend));
              const rate = formatRate(row.withdrawal?.rate ?? 0);
              return (
                <tr key={row.key}>
                  <th scope="row">
                    <span className="strategy">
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
                      {lastsUntil(row.lasts, shownYears, age)}
                    </span>
                  </td>
                  <td className="num">
                    <span className="success">
                      <span className="success-meter" aria-hidden="true">
                        <span className="success-fill" style={{ width: `${row.successRate * 100}%` }} />
                      </span>
                      {formatTargetRate(row.successRate)}
                    </span>
                  </td>
                  <td className="ending" title={currency(row.endingBalance)}>{shortMoney(row.endingBalance)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
