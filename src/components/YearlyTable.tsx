import {names} from "../lib/accounts";
import { formatTargetRate } from "../lib/format";
import { currency, otherCosts, type Basis, type YearPoint } from "../lib/projection";

interface Props {
  rows: YearPoint[];
  rule4Rows: YearPoint[];
  rule3Rows: YearPoint[];
  /** The chance your money lasts to the end of each year, from year 0. */
  odds: readonly number[];
  basis: Basis;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
}

export function YearlyTable({ rows, rule4Rows, rule3Rows, odds, basis, age }: Props) {
  const depletionIndex = rows.findIndex(row => row.depletedMonth !== null);

  // Income, costs and taxes get a column only when there are some.
  const hasIncome = rows.some(row => row.income.nominal > 0);
  const hasCosts = rows.some(row => otherCosts(row, "nominal") > 0);
  const hasTax = rows.some(row => row.tax.nominal > 0);

  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Year-by-year balances (scrollable)">
      <table className="data-table">
        <caption className="sr-only">
          Year-by-year spending, growth and balances for your plan, the 4% rule and the 3% rule, in{" "}
          {basis === "real" ? "today’s" : "future"} dollars
        </caption>
        <thead>
          <tr>
            <th scope="col">{age === null ? "Year" : "Your age"}</th>
            <th scope="col">Spending / mo</th>
            {hasIncome && <th scope="col">Income</th>}
            {hasCosts && <th scope="col">Other costs</th>}
            {hasTax && <th scope="col">Taxes</th>}
            <th scope="col">Growth</th>
            <th scope="col">Withdrawn</th>
            <th scope="col">
              Your balance
            </th>
            <th scope="col" className="col-chance" title="The share of simulated markets in which your money lasts to the end of the year">Chance it lasts</th>
            <th scope="col">
              4% rule
            </th>
            <th scope="col">
              3% rule
            </th>
            {rows[0]?.accounts&&names.flatMap(n=>[<th key={n}>{n} draw less deposits</th>,<th key={n+"end"}>{n} balance</th>])}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const isDepletion = row.depletedMonth !== null;
            const isAfter = depletionIndex !== -1 && index > depletionIndex;
            const growth = row.growth[basis];
            return (
              <tr key={row.year} className={isDepletion ? "is-depletion" : isAfter ? "is-after" : undefined}>
                <th scope="row">
                  {row.year === 0 ? "Start" : age === null ? `Year ${row.year}` : `${age + row.year - 1}–${age + row.year}`}
                  {isDepletion && <span className="row-flag">Runs out · mo {row.depletedMonth}</span>}
                </th>
                <td className="own">{currency(row.monthlySpend[basis])}</td>
                {hasIncome && <td className="own">{row.year === 0 ? "—" : currency(row.income[basis])}</td>}
                {hasCosts && <td className="own">{otherCosts(row, basis) > 0 ? currency(otherCosts(row, basis)) : "—"}</td>}
                {hasTax && <td className="own">{row.year === 0 ? "—" : currency(row.tax[basis])}</td>}
                <td className={growth < 0 ? "own is-neg" : "own"}>
                  {row.year === 0 ? "—" : `${growth >= 0 ? "+" : "−"}${currency(Math.abs(growth))}`}
                </td>
                <td className="own">
                  {row.year === 0 ? "—" : row.withdrawn[basis] < 0 ? `+${currency(-row.withdrawn[basis])} invested` : currency(row.withdrawn[basis])}
                </td>
                <td className="own col-balance">{currency(row.balance[basis])}</td>
                <td>{row.year === 0 ? "—" : formatTargetRate(odds[row.year] ?? 0)}</td>
                <td>{currency(rule4Rows[index]?.balance[basis] ?? 0)}</td>
                <td>{currency(rule3Rows[index]?.balance[basis] ?? 0)}</td>
                {rows[0]?.accounts&&names.flatMap((n,i)=>{
                  const scale=basis==="real"&&row.balance.nominal?row.balance.real/row.balance.nominal:1;
                  return [<td key={n}>{currency((basis==="real"?row.accounts?.realDraws:row.accounts?.draws)?.[i]??0)}</td>,<td key={n+"end"}>{currency((row.accounts?.end[i]??0)*scale)}</td>];
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
