import {useMemo,useState} from "react";
import {replay,trace,shortfalls} from "../lib/replay";
import {currency,type Basis} from "../lib/projection";
import {MIXES} from "../lib/mix";
import type {PlanSettings} from "../lib/storage";
import type {SimulationRun,SimulatedMarkets} from "../lib/simulation";

type Run={run:SimulationRun;markets:SimulatedMarkets};
function Trace({run,markets,path,start,basis}:Run & {path:number;start?:number;basis:Basis}){
  const months=run.fundedMonths[path];
  return <>
    <p>{months>=run.horizon*12?"Every payment covered":`First missed payment in year ${Math.floor(months/12)+1}, month ${months%12+1}`} · {basis==="real"?"Today’s":"Future"} dollars</p>
    <div className="table-scroll detail-scroll" tabIndex={0} role="region" aria-label="Path by year">
      <table className="data-table"><thead><tr><th>Year</th><th>After fees</th><th>Inflation</th><th>Balance</th></tr></thead>
        <tbody>{trace(run,markets,path,basis).map(row=><tr key={row.year}><th>{start?start+row.year-1:row.year}</th><td>{row.net.toFixed(2)}%</td><td>{row.inflation.toFixed(2)}%</td><td>{currency(row.left)}</td></tr>)}</tbody>
      </table>
    </div>
  </>
}
export function History({plan,stocks,start,select}:{plan:PlanSettings;stocks:number;start:number;select:(stocks:number,start:number)=>void}){
  const {starts,run,markets}=useMemo(()=>replay(plan,stocks),[plan,stocks]);
  const {earliest,count,reserveOnly}=shortfalls(run);
  const path=starts.indexOf(start);
  return <div className="tools">
    <p>Annual US stock and Treasury returns with observed inflation, rebalanced each year. No hypothetical stress or reshuffling. Overlapping periods are historical counts, not probabilities.</p>
    <div className="tool-grid">
      <label>Stock allocation<select value={stocks} onChange={e=>select(+e.target.value,start)}>{MIXES.map(m=><option key={m.stocks} value={m.stocks}>{m.stocks}% stocks · {100-m.stocks}% bonds</option>)}</select></label>
      <label>Period<select value={start} onChange={e=>select(stocks,+e.target.value)}>{starts.map((s,i)=><option key={s} value={s}>{s}–{s+run.years-1}{run.fundedMonths[i]<12*run.years?" · shortfall":""}</option>)}</select></label>
    </div>
    <p><b>{run.paths-count} of {run.paths}</b> periods funded all payments. {run.paths-count-reserveOnly} met all goals.</p>
    {earliest&&<button className="link-btn" onClick={()=>select(stocks,starts[earliest.p])}>Earliest shortfall · {starts[earliest.p]} start, month {earliest.m+1}</button>}
    <Trace run={run} markets={markets} path={path} basis={plan.basis} start={start}/>
  </div>
}
export function Failures({run,markets,basis}:Run & {basis:Basis}){
  const {count,median,bins,sample,reserveOnly}=shortfalls(run);
  const [year,set]=useState(0);
  const path=year?run.fundedMonths.findIndex(m=>Math.floor(m/12)+1===year): -1;
  const chosen=path<0?sample:path;
  return <div className="tools">
    <p><b>{count.toLocaleString("en-US")} of {run.paths.toLocaleString("en-US")}</b> runs missed a payment. {reserveOnly} funded all payments but missed the ending reserve.</p>
    {chosen!==undefined&&<>
      <p>Among payment failures the median time funded was <b>{median} months</b>. Choose a first shortfall year to see an actual run in that group.</p>
      <div className="distribution">{Array.from(bins,([y,n])=><button key={y} aria-pressed={year===y} onClick={()=>set(y)}><span>Year {y}</span><meter min={0} max={Math.max(...bins.values())} value={n}/>{n}</button>)}</div>
      <b>Run {chosen+1} · One simulated sequence</b>
      <Trace run={run} markets={markets} path={chosen} basis={basis}/>
    </>}
  </div>
}
