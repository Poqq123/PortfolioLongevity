import {useEffect,useRef,useState} from "react";
import {MAX_INCOMES,clampWhole,monthlyInput,targetOf} from "../lib/extras";
import {inputConfig,currency,type AmountKind} from "../lib/projection";
import {formatTargetRate} from "../lib/format";
import type {SearchResult,Limits} from "../lib/optimizer";
import type {PlanSettings} from "../lib/storage";
import {useNotices} from "./notices";
import {FieldNote,ValueBox} from "./ValueBox";

/** A limit on the search, with a box to type it in. */
interface LimitBox{
  key:string;
  label:string;
  kind:AmountKind;
  value:number;
  range:{min:number;max:number;low:string;high:string};
  set:(value:number)=>void;
  /** Set when emptying the box means none. */
  optional?:boolean;
  /** How far apart the amounts the search can use are, when it isn't 1. */
  step?:number;
  disabled?:boolean;
}
const formats:Record<AmountKind,(value:number)=>string>={
  money:currency,
  years:value=>value+(value===1?" year":" years"),
  percent:value=>value+"%"
};
const between=(kind:AmountKind,min:number,max:number)=>({min,max,low:formats[kind](min),high:formats[kind](max)});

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
  const available=inputConfig("portfolio").max-portfolio;
  const currentCut=plan.flexible?plan.maxCut:0;
  const existing=incomes[source];
  const adding=!existing&&canAdd;
  const maxYears=Math.max(0,Math.min(20,years-1-(existing?.to??0),plan.ages?75-plan.ages.you-(existing?.to??0):20));
  const lowest=inputConfig("spend").min;
  const [minimum,setMinimum]=useState(Math.max(lowest,Math.floor(spend*.8)));
  const [extra,setExtra]=useState(0);
  const [typedYears,setYears]=useState(0);
  const [cuts,setCuts]=useState(currentCut);
  const [wage,setWage]=useState(0);
  // Other wages can leave less room for more years.
  const extraYears=Math.min(typedYears,maxYears);
  const {noteFor,setNotice}=useNotices();
  const boxes:LimitBox[]=[
    {key:"minimum",label:"Minimum monthly spend",kind:"money",value:minimum,range:between("money",lowest,spend),set:setMinimum,disabled:locked},
    {key:"extra",label:"Extra starting savings up to",kind:"money",value:extra,range:between("money",0,available),set:setExtra,optional:true},
    {key:"years",label:"Extra work years up to",kind:"years",value:extraYears,range:between("years",0,maxYears),set:setYears,optional:true,disabled:!existing&&!canAdd},
    {key:"cuts",label:"Maximum cut",kind:"percent",value:cuts,range:between("percent",0,50),set:setCuts,optional:true,step:5}
  ];
  const wageBox:LimitBox={key:"wage",label:"New wages a month, inflation-linked",kind:"money",value:wage,range:between("money",0,monthlyInput.max),set:setWage,optional:true};
  const shown=adding?[...boxes,wageBox]:boxes;
  const noteOf=({key,range,value}:LimitBox)=>noteFor(key+range.high,value);
  const draw=(box:LimitBox)=>{
    const {key,label,kind,value,range,set,optional,step=1,disabled}=box;
    return <label key={key}>{label}<ValueBox {...range} id={"limit-"+key} label={label} kind={kind} format={formats[kind]} disabled={disabled}
      value={value} clamp={next=>clampWhole(next/step,{min:range.min/step,max:range.max/step})*step} step={step>1?formats[kind](step):undefined}
      onChange={set} onClear={optional?()=>set(0):undefined}
      onNotice={next=>setNotice(key+range.high,next)} describedBy={noteOf(box)?"limit-"+key+"-note":undefined}/></label>;
  };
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
  return <form className="tools" onChange={cancel} onSubmit={event=>{
    event.preventDefault();
    search({minimum:locked?spend:minimum,extra,years:extraYears,wage:adding?wage:0,source,cuts});
  }}>
    <p>Test a selection of combinations on the same 5,000 markets. The search checks spending near each limit. It can miss other solutions, especially with guardrails.</p>
    <label className="inline-check"><input type="checkbox" checked={locked} onChange={e=>lock(e.target.checked)}/>Keep spending at {currency(spend)}/mo</label>
    <div>
      <div className="tool-grid">
        {boxes.map(draw)}
        <label>Work income<select value={source} onChange={e=>setSource(+e.target.value)}>
          {canAdd&&<option value={-1}>New wages from year 1</option>}
          {eligible.map(({i,item})=><option key={i} value={i}>{item.name||"Wages"} · {currency(item.monthly)} · ends year {item.to}</option>)}
          {!canAdd&&!eligible.length&&<option value={-1}>No eligible wages</option>}
        </select></label>
        {adding&&draw(wageBox)}
      </div>
      {shown.map(box=><FieldNote key={box.key} id={"limit-"+box.key+"-note"} text={noteOf(box)}/>)}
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
