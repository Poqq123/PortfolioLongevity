import {useState} from "react";
import {TARGETS, type Extras, type Target, monthlyInput} from "../lib/extras";
import {currency,inputConfig} from "../lib/projection";
import {names, sum, readAccounts, type Triple} from "../lib/accounts";

type Props={extras:Extras;change:(next:Extras)=>void};
export function Goals({extras,change}:Props){
  return <div className="tools">
    <label>Success target<select value={extras.target??90} onChange={e=>change({...extras,target:Number(e.target.value) as Target})}>
      {TARGETS.map(t=><option key={t} value={t}>{t}%</option>)}
    </select></label>
    <label>Minimum ending balance ($)<input key={extras.reserve??0} type="number" min={0} max={100000000} defaultValue={extras.reserve??0}
      onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}
      onBlur={e=>{const reserve=Math.min(100000000,Math.max(0,Math.round(Number(e.target.value)||0)));e.target.value=String(reserve);change({...extras,reserve})}}/></label>
    <p>In today’s dollars. Set to zero to measure spending alone.</p>
    {extras.importWarning && <p role="status">Review imported totals and taxes. The link has missing, adjusted or unsupported details. Savings stay pooled unless you specify the split.</p>}
    {extras.taxIncluded && <p>BracketWise already includes taxes. Longview’s additional taxes on income and withdrawals are off.</p>}
  </div>
}

const orders:Triple[]=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
export function AccountsEditor({extras,change,total}:Props & {total:number}){
  const a=extras.accounts;
  const [balances,set]=useState<Triple>(a?.balances??[0,0,0]);
  const remaining=total-sum(balances);
  return <form className="tools" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const accounts=readAccounts({balances,rates:names.map((_,i)=>extras.taxIncluded?0:Number(data.get("rate"+i))),order:orders[Number(data.get("order"))],surplus:Number(data.get("surplus"))});
    if(accounts&&!remaining) change({...extras,accounts,importWarning:false});
  }}>
    <p>Allocate {currency(total)}. All accounts use the same market returns. Changes to total savings, including annual checkups, scale balances proportionally.</p>
    {names.map((name,i)=><div className="tool-grid" key={name}>
      <label>{name} ($)<input type="number" required min={0} max={total} defaultValue={balances[i]} onChange={e=>{const next:Triple=[...balances];next[i]=Number(e.target.value);set(next)}}/></label>
      <label>Draw tax (%)<input aria-label={name+" effective tax"} disabled={extras.taxIncluded} required type="number" name={"rate"+i} min={0} max={90} step="0.1" defaultValue={a?.rates[i]??0}/></label>
    </div>)}
    <p aria-live="polite">{remaining?currency(Math.abs(remaining))+(remaining>0?" left to allocate":" over total"):"Balances match savings"}</p>
    <label>Withdrawal order<select name="order" defaultValue={a?orders.findIndex(o=>String(o)===String(a.order)):0}>
      {orders.map((o,i)=><option key={i} value={i}>{o.map(k=>names[k]).join(" → ")}</option>)}</select></label>
    <label>Invest surplus in<select name="surplus" defaultValue={a?.surplus??0}>{names.map((n,i)=><option key={i} value={i}>{n}</option>)}</select></label>
    <p>Set an effective tax rate for each gross withdrawal. The rate under Taxes and fees applies only to outside income in this mode.</p>
    <button className="btn btn-outline" disabled={remaining!==0}>Apply accounts</button>
    {a&&<button type="button" className="link-btn" onClick={()=>change({...extras,accounts:undefined})}>Use pooled savings</button>}
  </form>
}

export function TaxReset({extras,convert}:{extras:Extras;convert:(spend:number,extras:Extras)=>void}){
  const {min,max}=inputConfig("spend");
  return <details><summary>Use Longview tax estimates</summary>
    <form className="tools" onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      const incomes=extras.incomes.map((item,i)=>({...item,monthly:Number(data.get(String(i)))}));
      convert(Number(data.get("budget")),{...extras,incomes,taxIncluded:false,tax:0});
    }}>
      <p>Replace all imported amounts before setting local rates. Review any added costs separately.</p>
      <label>Monthly spending excluding taxes ($)<input name="budget" min={min} max={max} required type="number"/></label>
      {extras.incomes.map((item,i)=><label key={i}>{item.name||"Income "+(i+1)} before tax ($/mo)<input type="number" required name={String(i)} min={0} max={monthlyInput.max}/></label>)}
      <button className="btn btn-outline">Replace amounts and unlock rates</button>
    </form>
  </details>
}
