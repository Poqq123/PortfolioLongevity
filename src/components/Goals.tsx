import {useState} from "react";
import {TARGETS, clampWhole, type Extras, type Target, monthlyInput, reserveInput} from "../lib/extras";
import {clampInput,currency,inputConfig,parseAmount,parseWithin} from "../lib/projection";
import {names, sum, readAccounts, type Triple} from "../lib/accounts";
import {useNotices, type Notices} from "./notices";
import {FieldNote, ValueBox} from "./ValueBox";

type Props={extras:Extras;change:(next:Extras)=>void};
export function Goals({extras,change,notices:{noteFor,setNotice}}:Props & {notices:Notices}){
  const reserve=extras.reserve??0;
  const note=noteFor("reserve",reserve);
  const setReserve=(reserve:number)=>change({...extras,reserve});
  return <div className="tools">
    <label>Success target<select value={extras.target??90} onChange={e=>change({...extras,target:Number(e.target.value) as Target})}>
      {TARGETS.map(t=><option key={t} value={t}>{t}%</option>)}
    </select></label>
    <div>
      <label>Minimum ending balance<ValueBox {...reserveInput} id="reserve" label="Minimum ending balance" kind="money" format={currency}
        value={reserve} clamp={next=>clampWhole(next,reserveInput)} onChange={setReserve} onClear={()=>setReserve(0)}
        onNotice={next=>setNotice("reserve",next)} describedBy={note?"reserve-note reserve-hint":"reserve-hint"}/></label>
      <FieldNote id="reserve-note" text={note}/>
    </div>
    <p id="reserve-hint">In today’s dollars. Set to zero to measure spending alone.</p>
    {extras.importWarning && <p role="status">Review imported totals and taxes. The link has missing, adjusted or unsupported details. Savings stay pooled unless you specify the split.</p>}
    {extras.taxIncluded && <p>BracketWise already includes taxes. Longview’s additional taxes on income and withdrawals are off.</p>}
  </div>
}

/** What an amount someone is still typing comes to: nothing in an empty box, and null while it can't be read. */
function typedSoFar(text:string){
  const amount=text.trim()?parseAmount("money",text):0;
  return amount===null?null:Math.round(amount);
}

const taxRange={min:0,max:90,low:"0%",high:"90%"};
const clampDrawTax=(rate:number)=>Math.round(Math.min(taxRange.max,Math.max(taxRange.min,rate))*10)/10;

const orders:Triple[]=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
export function AccountsEditor({extras,change,total}:Props & {total:number}){
  const a=extras.accounts;
  const [entered,setEntered]=useState<Triple>(a?.balances??[0,0,0]);
  const [rates,setRates]=useState<Triple>(a?.rates??[0,0,0]);
  const put=(all:Triple,i:number,amount:number)=>all.map((other,k)=>k===i?amount:other) as Triple;
  const enter=(i:number,amount:number)=>setEntered(all=>put(all,i,amount));
  const setRate=(i:number,rate:number)=>setRates(all=>put(all,i,rate));
  // An amount counts from the moment it's typed, so what's left to allocate keeps up with it.
  const [typing,setTyping]=useState<{box:string;amount:number|null}|null>(null);
  const balances=entered.map((amount,i)=>typing?.box==="account-"+i?typing.amount??amount:amount) as Triple;
  const remaining=total-sum(balances);
  // With an amount or a rate that can't be used, applying them would leave out what was just typed.
  const ready=remaining===0&&typing?.amount!==null;
  const {noteFor,setNotice}=useNotices();
  const range={min:0,max:total,low:currency(0),high:currency(total)};
  return <form className="tools" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const accounts=readAccounts({balances,rates:extras.taxIncluded?[0,0,0]:rates,order:orders[Number(data.get("order"))],surplus:Number(data.get("surplus"))});
    if(accounts&&ready) change({...extras,accounts,importWarning:false});
  }}>
    <p>Allocate {currency(total)}. All accounts use the same market returns. Changes to total savings, including annual checkups, scale balances proportionally.</p>
    {names.map((name,i)=>{
      const id="account-"+i;
      const note=noteFor(id,entered[i]);
      const taxId="draw-tax-"+i;
      const taxNote=noteFor(taxId,rates[i]);
      return <div key={name}>
        <div className="tool-grid">
          <label>{name}<ValueBox {...range} id={id} label={name} kind="money" format={currency}
            value={entered[i]} clamp={next=>clampWhole(next,range)} onChange={next=>enter(i,next)} onClear={()=>enter(i,0)}
            onDraft={text=>setTyping(text===null?null:{box:id,amount:typedSoFar(text)})}
            onNotice={next=>setNotice(id,next)} describedBy={note?id+"-note":undefined}/></label>
          <label>Draw tax<ValueBox {...taxRange} id={taxId} label={name+" effective tax"} kind="percent" format={rate=>rate+"%"} disabled={extras.taxIncluded}
            value={rates[i]} clamp={clampDrawTax} onChange={next=>setRate(i,next)} onClear={()=>setRate(i,0)}
            onDraft={text=>setTyping(text===null?null:{box:taxId,amount:text.trim()?parseWithin("percent",text,taxRange):0})}
            onNotice={next=>setNotice(taxId,next)} describedBy={taxNote?taxId+"-note":undefined}/></label>
        </div>
        <FieldNote id={id+"-note"} text={note}/>
        <FieldNote id={taxId+"-note"} text={taxNote}/>
      </div>
    })}
    <p aria-live="polite">{remaining?currency(Math.abs(remaining))+(remaining>0?" left to allocate":" over total"):"Balances match savings"}</p>
    <label>Withdrawal order<select name="order" defaultValue={a?orders.findIndex(o=>String(o)===String(a.order)):0}>
      {orders.map((o,i)=><option key={i} value={i}>{o.map(k=>names[k]).join(" → ")}</option>)}</select></label>
    <label>Invest surplus in<select name="surplus" defaultValue={a?.surplus??0}>{names.map((n,i)=><option key={i} value={i}>{n}</option>)}</select></label>
    <p>Set an effective tax rate for each gross withdrawal. The rate under Taxes and fees applies only to outside income in this mode.</p>
    <button className="btn btn-outline" disabled={!ready}>Apply accounts</button>
    {a&&<button type="button" className="link-btn" onClick={()=>change({...extras,accounts:undefined})}>Use pooled savings</button>}
  </form>
}

export function TaxReset({extras,convert}:{extras:Extras;convert:(spend:number,extras:Extras)=>void}){
  const {incomes}=extras;
  // The spending first, then each income. They start empty, so none of the imported amounts is kept by accident.
  const [amounts,setAmounts]=useState<(number|null)[]>([null,...incomes.map(()=>null)]);
  const [unusable,setUnusable]=useState(false);
  const {noteFor,setNotice}=useNotices();
  const {min,max,low,high}=inputConfig("spend");
  const boxes=[
    {label:"Monthly spending excluding taxes",range:{min,max,low,high},clamp:(next:number)=>clampInput("spend",next)},
    ...incomes.map(({name},i)=>({label:(name||"Income "+(i+1))+" before tax, a month",range:monthlyInput,clamp:(next:number)=>clampWhole(next,monthlyInput)}))
  ];
  const set=(i:number,amount:number|null)=>setAmounts(all=>all.map((other,k)=>k===i?amount:other));
  return <details><summary>Use Longview tax estimates</summary>
    <form className="tools" onSubmit={event=>{
      event.preventDefault();
      const [budget,...monthly]=amounts.filter(amount=>amount!==null);
      if(unusable||monthly.length!==incomes.length) return;
      convert(budget,{...extras,incomes:incomes.map((item,i)=>({...item,monthly:monthly[i]})),taxIncluded:false,tax:0});
    }}>
      <p>Replace all imported amounts before setting local rates. Review any added costs separately.</p>
      {boxes.map(({label,range,clamp},i)=>{
        const id="replace-"+i;
        const note=noteFor(id,amounts[i]);
        return <div key={id}>
          <label>{label}<ValueBox {...range} id={id} label={label} kind="money" format={currency} required
            value={amounts[i]} clamp={clamp} onChange={next=>set(i,next)} onClear={()=>set(i,null)}
            onDraft={text=>setUnusable(!!text?.trim()&&parseWithin("money",text,range)===null)}
            onNotice={next=>setNotice(id,next)} describedBy={note?id+"-note":undefined}/></label>
          <FieldNote id={id+"-note"} text={note}/>
        </div>
      })}
      <button className="btn btn-outline" disabled={unusable}>Replace amounts and unlock rates</button>
    </form>
  </details>
}
