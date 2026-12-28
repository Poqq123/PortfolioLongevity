import {useEffect,useRef,useState} from "react";
import {MAX_INCOMES,monthlyInput,targetOf} from "../lib/extras";
import {inputConfig,currency} from "../lib/projection";
import {formatTargetRate} from "../lib/format";
import type {SearchResult,Limits} from "../lib/optimizer";
import type {PlanSettings} from "../lib/storage";

export function Optimizer({plan,rate,apply}:{plan:PlanSettings;rate:number;apply:(next:PlanSettings)=>void}){
  const {portfolio,spend,years}=plan.values;
  const {incomes}=plan.extras;
  const eligible=incomes.map((item,i)=>({item,i})).filter(({item})=>item.wage==="extend"&&item.monthly&&item.to&&item.to<years);
  const canAdd=incomes.length<MAX_INCOMES;
  const [source,setSource]=useState(canAdd?-1:eligible[0]?.i??-1);
  const [locked,lock]=useState(false);
  const [progress,setProgress]=useState<number|null>(null);
  const [result,setResult]=useState<SearchResult>();
  const [error,setError]=useState(false);
  const worker=useRef<Worker|null>(null);
  useEffect(()=>()=>worker.current?.terminate(),[]);
  function cancel(){
    worker.current?.terminate();
    worker.current=null;
    setProgress(null);setResult(undefined);setError(false);
  }
  function search(limits:Limits){
    cancel();
    setProgress(0);
    const fail=()=>{cancel();setError(true)};
    try{
      const task=worker.current=new Worker(new URL("../lib/optimizer.worker.ts",import.meta.url),{type:"module"});
      task.onerror=fail;
      task.onmessage=({data})=>{
        if(task!==worker.current)return;
        if(data.error)fail();
        else if(data.result){cancel();setResult(data.result)}
        else setProgress(data.progress);
      };
      task.postMessage({plan,limits});
    }catch{fail()}
  }
  const available=inputConfig("portfolio").max-portfolio;
  const currentCut=plan.flexible?plan.maxCut:0;
  const existing=incomes[source];
  const maxYears=Math.max(0,Math.min(20,years-1-(existing?.to??0),plan.ages?75-plan.ages.you-(existing?.to??0):20));
  return <form className="tools" onChange={cancel} onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const get=(key:string)=>Number(data.get(key));
    search({minimum:locked?spend:get("minimum"),extra:get("extra"),years:get("years"),wage:get("wage"),source,cuts:get("cuts")});
  }}>
    <p>Test a selection of combinations on the same 5,000 markets. The search checks spending near each limit. It can miss other solutions, especially with guardrails.</p>
    <label className="inline-check"><input type="checkbox" checked={locked} onChange={e=>lock(e.target.checked)}/>Keep spending at {currency(spend)}/mo</label>
    <div className="tool-grid">
      <label>Minimum monthly spend ($)<input name="minimum" type="number" disabled={locked} required min={inputConfig("spend").min} max={spend} defaultValue={Math.max(100,Math.floor(spend*.8))}/></label>
      <label>Extra starting savings up to ($)<input name="extra" type="number" min={0} max={available} defaultValue={0} required/></label>
      <label>Extra work years up to<input name="years" type="number" min={0} max={maxYears} defaultValue={0} required disabled={!existing&&!canAdd}/></label>
      <label>Maximum cut (%)<input name="cuts" type="number" step={5} min={0} max={50} defaultValue={currentCut} required/></label>
      <label>Work income<select value={source} onChange={e=>setSource(+e.target.value)}>
        {canAdd&&<option value={-1}>New wages from year 1</option>}
        {eligible.map(({i,item})=><option key={i} value={i}>{item.name||"Wages"} · {currency(item.monthly)} · ends year {item.to}</option>)}
        {!canAdd&&!eligible.length&&<option value={-1}>No eligible wages</option>}
      </select></label>
      {!existing&&canAdd&&<label>New wages ($/mo, inflation-linked)<input name="wage" type="number" min={0} max={monthlyInput.max} defaultValue={0} required/></label>}
    </div>
    <p>Only income marked “Wages · allow extension” can be extended. For new work, enter both years and wages. Work ends by age 75 when age is set.</p>
    {progress===null?<button className="btn btn-outline">Find combinations</button>:<button type="button" className="btn btn-outline" onClick={cancel}>Cancel search · {progress}%</button>}
    {error&&<p role="alert">Check work years and wages, then retry. This search requires browser workers.</p>}
    {result&&!result.choices.length&&<p role="status">{rate>=targetOf(plan.extras)?"Your current plan already meets the target. No distinct trade-off found.":result.closest?`No combination tested reached the target. Best observed success was ${formatTargetRate(result.closest.rate)}, ${((targetOf(plan.extras)-result.closest.rate)*100).toFixed(2)} percentage points short.`:"No changes within these limits."}</p>}
    {result?.choices.map(({plan:next,years,rate:after,cuts,income,funding},i)=><div className="choice" key={i}>
      <b>Option {i+1} · {formatTargetRate(rate)} → {formatTargetRate(after)} success</b>
      <p>Spending {currency(spend)} → {currency(next.values.spend)}/mo · Savings {currency(portfolio)} → {currency(next.values.portfolio)}</p>
      <p>{years?(existing?`${existing.name||"Wages"} at ${currency(income)}/mo through year ${existing.to} → ${existing.to!+years}`:`New wages $0 → ${currency(income)}/mo for ${years} years`):"Work and income unchanged"} · Cut limit {currentCut}% → {cuts}% · Spending funded {formatTargetRate(funding)}</p>
      <button className="btn btn-outline" type="button" onClick={()=>apply(next)}>Try option {i+1}</button>
    </div>)}
  </form>
}
