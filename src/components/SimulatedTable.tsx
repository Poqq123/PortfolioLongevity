import type {BalanceBand} from "../lib/simulation";
import {currency} from "../lib/projection";
import {formatTargetRate} from "../lib/format";

export function SimulatedTable({band,odds,age}:{band:BalanceBand;odds:number[];age:number|null}){
  return <div className="table-scroll" tabIndex={0} role="region" aria-label="Simulated balances">
    <table className="data-table"><thead><tr><th>Year</th>{age!==null&&<th>End age</th>}<th>10th percentile</th><th>Median</th><th>90th percentile</th><th>Spending funded</th></tr></thead>
    <tbody>{band.p50.map((amount,y)=><tr key={y}><th>{y||"Start"}</th>{age!==null&&<td>{age+y}</td>}<td>{currency(band.p10[y])}</td><td className="own col-balance">{currency(amount)}</td><td>{currency(band.p90[y])}</td><td>{formatTargetRate(odds[y])}</td></tr>)}</tbody>
    </table></div>
}
