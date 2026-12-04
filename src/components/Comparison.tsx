import { CircleAlert, CircleCheck } from "lucide-react";
import { compactMoney, currency, type Basis } from "../lib/projection";
import { formatLasts, isFullHorizon } from "../lib/format";

export interface StrategyRow {
  key: "custom" | "rule4" | "rule3";
  name: string;
  monthlySpend: number;
  rate: number;
  fundedMonths: number;
  endingBalance: number;
}

interface Props {
  rows: StrategyRow[];
  horizonYears: number;
  basis: Basis;
}

export function Comparison({ rows, horizonYears, basis }: Props) {
  return (
    <section className="card compare-card" aria-labelledby="compare-title">
      <div className="card-head">
        <div>
          <h2 id="compare-title">Strategy comparison</h2>
          <p className="card-sub">
            Same markets, same horizon. Only the spending changes. Balances in {basis === "real" ? "today’s" : "future"} dollars.
          </p>
        </div>
      </div>

      <div className="compare-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">Strategy</th>
              <th scope="col" className="col-wide">Monthly spend</th>
              <th scope="col" className="col-wide">Withdrawal rate</th>
              <th scope="col">Lasts</th>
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
              return (
                <tr key={row.key}>
                  <th scope="row">
                    <span className="strategy">
                      <i className={`key key-${row.key}`} aria-hidden="true" />
                      <span className="strategy-name">{row.name}</span>
                      <span className="strategy-sub">
                        <span>{monthly}/mo</span>
                        <span>{row.rate.toFixed(2)}% a year</span>
                      </span>
                    </span>
                  </th>
                  <td className="col-wide num">
                    {monthly}
                    <span className="unit">/mo</span>
                  </td>
                  <td className="col-wide num">{row.rate.toFixed(2)}%</td>
                  <td>
                    <span className={full ? "lasts is-good" : "lasts is-crit"}>
                      <Icon size={15} aria-hidden="true" />
                      {formatLasts(row.fundedMonths, horizonYears)}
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
