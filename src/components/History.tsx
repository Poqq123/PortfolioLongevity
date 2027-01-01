import {useMemo,useState} from "react";
import {replay,trace,shortfalls} from "../lib/replay";
import {currency,type Basis} from "../lib/projection";
import {MIXES} from "../lib/mix";
import {formatSpan} from "../lib/format";
import {describeDuration} from "../lib/outlook";
import type {PlanSettings} from "../lib/storage";
import type {SimulationRun,SimulatedMarkets} from "../lib/simulation";
import {Fold} from "./Fold";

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
/** How the plan would have done if it had started in each year there's a full record for. One of those periods can be opened up. */
export function History({plan,stocks,start,select}:{plan:PlanSettings;stocks:number;start:number;select:(stocks:number,start:number)=>void}){
  const {starts,run,markets}=useMemo(()=>replay(plan,stocks),[plan,stocks]);
  const {count,earliest,reserveOnly}=shortfalls(run);
  const {years,rate}=plan.values;
  const {reserve}=plan.extras;
  const lasted=run.paths-count;
  const worst=earliest&&starts[earliest.p];
  return <section className="card coverage" aria-labelledby="past-title">
    <h2 id="past-title">How would it have done in the past?</h2>
    <p>Savings would have lasted in <b>{lasted===run.paths?`all ${lasted}`:`${lasted} of ${run.paths}`}</b> past {years}-year periods, one starting each year from {starts[0]} to {starts[starts.length-1]}.
      {!!reserve&&lasted>0&&` ${reserveOnly?`Of those, ${lasted-reserveOnly}`:lasted===1?"It":"All of those"} also ended with at least ${currency(reserve)} in today’s dollars.`}
      {earliest&&<> The worst start was <b>{worst}</b>, when they would have lasted {describeDuration(earliest.m,{years,shown:years,age:plan.ages?.you??null}).lasts}.</>}
    </p>
    <p className="returns-note">This uses what US prices and {stocks}% stocks{stocks<100?` with ${100-stocks}% bonds`:""} really did, year by year, in place of your {rate.toFixed(1)}% return and {plan.values.inflation.toFixed(1)}% inflation. The periods overlap, so treat this as a record of the past, not as odds.</p>
    <Fold title="Look at one period" summary={`${start}–${start+years-1} · ${stocks}% stocks`}>
      <div className="tools">
        <div className="tool-grid">
          <label>Stock allocation<select value={stocks} onChange={e=>select(+e.target.value,start)}>{MIXES.map(m=><option key={m.stocks} value={m.stocks}>{m.stocks}% stocks · {100-m.stocks}% bonds</option>)}</select></label>
          <label>Period<select value={start} onChange={e=>select(stocks,+e.target.value)}>{starts.map((s,i)=><option key={s} value={s}>{s}–{s+years-1}{run.fundedMonths[i]<12*run.years?" · fell short":""}</option>)}</select></label>
        </div>
        {worst&&worst!==start&&<button type="button" className="link-btn" onClick={()=>select(stocks,worst)}>Show the worst start, {worst}</button>}
        <Trace run={run} markets={markets} path={starts.indexOf(start)} basis={plan.basis} start={start}/>
      </div>
    </Fold>
  </section>
}
export function Failures({run,markets,basis}:Run & {basis:Basis}){
  const {count,median,bins,sample,reserveOnly}=shortfalls(run);
  const [year,set]=useState(0);
  const path=year?run.fundedMonths.findIndex(m=>Math.floor(m/12)+1===year): -1;
  const chosen=path<0?sample:path;
  return <div className="tools">
    <p><b>{count.toLocaleString("en-US")} of {run.paths.toLocaleString("en-US")}</b> runs missed a payment.{reserveOnly>0&&` ${reserveOnly.toLocaleString("en-US")} made every payment but ended below your minimum balance.`}</p>
    {chosen!==undefined&&median!==null&&<>
      <p>{count===1?"It":"Half of those"} covered spending for {count===1?"":"at least "}<b>{median<1?"less than a month":formatSpan(median)}</b>. Pick the year payments were first missed to see {count===1?"it":"one of those runs"}.</p>
      <div className="distribution">{Array.from(bins,([y,n])=><button type="button" key={y} aria-pressed={year===y} onClick={()=>set(y)}><span>Year {y}</span><meter min={0} max={Math.max(...bins.values())} value={n}/>{n.toLocaleString("en-US")}</button>)}</div>
      <b>Run {(chosen+1).toLocaleString("en-US")} · One simulated sequence</b>
      <Trace run={run} markets={markets} path={chosen} basis={basis}/>
    </>}
  </div>
}
