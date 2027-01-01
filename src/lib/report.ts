import {PDFDocument,StandardFonts,rgb,type PDFPage} from "pdf-lib";
import {countOf,formatTargetRate,formatSpan} from "./format";
import {describeBenefits} from "./couple";
import {aloneLess,describeBill,describeChange,describeCost,describePay} from "./extras";
import {names} from "./accounts";
import {currency,scenarios,type YearPoint} from "./projection";
import {type BalanceBand,type SimulationRun,type NormalDraws} from "./simulation";
import {modelDefinition} from "./models";
import {outcomeOf,type Outcome} from "./outcome";
import {replay,shortfalls,windows,trace} from "./replay";
import type {PlanSettings,SavedPlan} from "./storage";

export interface Snapshot{
  settings:PlanSettings;
  outcome:Outcome;
  band:BalanceBand;
  rows:YearPoint[];
  odds:number[];
  run:SimulationRun;
  draws:NormalDraws;
  compared:readonly SavedPlan[];
  history:{stocks:number;start:number};
  date:string;
  name?:string;
}
const green=rgb(.07,.34,.25),ink=rgb(.09,.19,.15),muted=rgb(.31,.39,.36);
const wash=rgb(.87,.94,.9);

// Built-in PDF fonts are available offline. Keep unsupported letters identifiable.
const printable=(text:string)=>Array.from(text.replace(/[\r\n\t]+/g," ").replace(/−/g,"-").replace(/→/g," to "),c=>
  /[ -~\u00a1-\u00ff’“”–—]/.test(c)?c:"[U+"+c.codePointAt(0)!.toString(16).toUpperCase()+"]").join("");

export async function makeReport(snapshot:Snapshot){
  const {settings,outcome,band,run,history,rows,compared,draws,date,odds}=snapshot;
  const {values:v,basis,scenario,model,seed,extras:x,ages}=settings;
  const {years}=v;
  const dollars=basis==="real"?"Today’s dollars":"Future dollars";
  const doc=await PDFDocument.create();
  doc.setTitle("Longview retirement report");
  const regular=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  let page:PDFPage;
  let y=0;
  const draw=(text:string,x:number,height:number,size=10,strong=false,color=ink)=>{
    page.drawText(printable(text),{x,y:height,size,font:strong?bold:regular,color});
  };
  function newPage(title:string){
    page=doc.addPage([612,792]);
    draw("LONGVIEW    /    RETIREMENT PLANNING",42,748,10,true,green);
    draw(date,480,748,10,false,muted);
    draw(title,42,706,23,true);
    draw("Illustrative estimates only    /    "+dollars,42,30,9,false,muted);
    draw(String(doc.getPageCount()),550,30,9,true,green);
    y=677;
  }
  function line(text:string,heading=false){
    const font=heading?bold:regular;
    const size=heading?13:10.5;
    if(y<(heading?102:67))newPage("Plan details");
    if(heading)y-=11;
    let value=printable(text);
    while(value.length){
      if(y<65)newPage("Plan details");
      let end=Math.min(110,value.length);
      while(end>1&&font.widthOfTextAtSize(value.slice(0,end),size)>525)end--;
      if(end<value.length&&value.lastIndexOf(" ",end)>end*.55)end=value.lastIndexOf(" ",end);
      draw(value.slice(0,end),42,y,size,heading,heading?green:ink);
      value=value.slice(end).trimStart();
      y-=heading?22:16;
    }
  }
  function tableRow(cells:string[],header=false){
    const w=528/cells.length;
    if(header)page.drawRectangle({x:42,y:y-6,width:528,height:19,color:wash});
    cells.forEach((cell,i)=>{
      const font=header?bold:regular;
      const size=Math.min(9,(w-5)/Math.max(.001,font.widthOfTextAtSize(printable(cell),1)));
      draw(cell,46+i*w,y,size,header);
    });
    y-=19;
  }
  const risk=shortfalls(run);
  const pct=formatTargetRate(outcome.successRate);
  const target=x.target??90;
  newPage("Retirement outlook");
  line(snapshot.name||"Current plan",true);
  line(currency(v.portfolio)+" saved   /   "+currency(v.spend)+" per month   /   "+years+" years   /   "+dollars);
  line(pct+" success   ·   "+target+"% target   ·   "+Math.round(run.successRate*run.paths).toLocaleString("en-US")+" of "+run.paths.toLocaleString("en-US")+" runs",true);
  line(formatTargetRate(run.fundingRate??run.successRate)+" funded spending. Ending reserve goal is "+currency(x.reserve??0)+" in today’s dollars.");
  line("At least "+target+"% funded "+formatSpan(outcome.lasts)+(outcome.lasts>=run.years*12?" or more":"")+". Median ending balance was "+currency(outcome.left[basis])+".");
  line("Monthly spending at target    "+(outcome.successSpend?currency(outcome.successSpend):"Unavailable"));
  line("Simulated balances    /    "+dollars,true);
  const top=y, bottom=y-135, peak=Math.max(...band.p90,1);
  const point=(i:number,value:number)=>({x:42+i*526/years,y:bottom+135*value/peak});
  for(let i=1;i<=years;i++){
    for(const key of ["p10","p90","p50"] as const){
      page!.drawLine({start:point(i-1,band[key][i-1]),end:point(i,band[key][i]),color:key==="p50"?green:rgb(.48,.65,.56),thickness:key==="p50"?2:1});
    }
  }
  draw("Start",42,bottom-15,9);
  draw("Year "+years,522,bottom-15,9);
  y=top-171;
  line("Dark green shows the median. Light lines show P10 and P90. Scale runs from $0 to "+currency(peak)+".");
  line("What could go wrong",true);
  line(countOf(risk.count,"path")+" missed a payment"+(risk.median!==null?", after a median of "+formatSpan(risk.median):"")+"."+(x.reserve?" "+risk.reserveOnly.toLocaleString("en-US")+" funded all spending but missed the reserve.":""));
  line("Losses early in retirement can force larger sales while prices are low. Percentiles summarize different paths each year. Actual returns, inflation, taxes and spending can differ.");
  line("The model uses monthly withdrawals after growth and effective tax rates. It excludes detailed tax brackets, mandatory distributions and inherited-account rules. Results are estimates, not guarantees.");
  newPage("Assumptions and comparisons");
  line(modelDefinition(model).label+"   /   Seed "+seed+"   /   "+countOf(run.paths,"path"),true);
  line(v.rate+"% annual compound return before fees, "+v.volatility+"% volatility and "+v.inflation+"% inflation.");
  line(scenario==="steady"?"No stress test":"Stress scenario    "+scenarios.find(t=>t.key===scenario)?.label);
  line("Annual fee "+x.fee+"%. "+(x.taxIncluded?"Taxes included by BracketWise.":(x.accounts?"Outside income tax ":"Overall tax ")+x.tax+"%."));
  if(x.importWarning)line("Imported figures need review for missing or unsupported details.");
  line(settings.flexible?"Guardrails with a maximum cut of "+settings.maxCut+"%.":"Fixed inflation-adjusted spending.");
  if(ages)line("Starting age "+ages.you+(ages.partner!==null?", partner "+ages.partner:"")+". Lifetime estimates are separate from the spending target.");
  if(ages&&ages.partner!==null)line("After the first death, the lifetime estimate has "+aloneLess(x)+"% less spending. "+(describeBenefits(x)??""));
  line("Cash flows",true);
  if(!x.incomes.length)line("No outside income.");
  x.incomes.forEach(i=>line(describePay(i,ages?.you??null)+(i.rises?" · inflation-linked":" · fixed amount")+(i.wage==="extend"?" (extendable wages)":i.wage?" (fixed wages)":"")));
  x.bills.forEach(i=>line(describeBill(i,ages?.you??null)+(i.rises?" · inflation-linked":" · fixed amount")));
  x.costs.forEach(i=>line(describeCost(i,ages?.you??null)));
  if(x.change)line(describeChange(x.change,ages?.you??null));
  const a=x.accounts;
  if(a){
    line("Withdrawals in order",true);
    a.order.forEach(i=>line(names[i]+"    "+currency(a.balances[i])+"    "+a.rates[i]+"% effective withdrawal tax"));
    line("Surplus goes to "+names[a.surplus]+".");
  }else line("Savings are pooled.");
  if(compared.length){
    line("Saved comparisons on the current draw",true);
    for(const other of compared){
      const o=outcomeOf(other.settings,draws);
      const {values,extras}=other.settings;
      line(other.name+"    "+formatTargetRate(o.successRate)+" success against "+(extras.target??90)+"%    "+values.years+" years");
      line(currency(values.spend)+"/mo    "+currency(extras.reserve??0)+" real reserve    Median "+currency(o.left[basis]));
    }
  }
  const h=replay(settings,history.stocks);
  const index=windows(years).indexOf(history.start);
  const last=trace(h.run,h.markets,index,basis).at(-1)!;
  line("Historical replay    /    "+history.start+"–"+(history.start+years-1),true);
  line(history.stocks+"% stocks, "+(100-history.stocks)+"% bonds, rebalanced annually. Observed inflation and returns replace hypothetical shocks.");
  line("Funded "+formatSpan(h.run.fundedMonths[index])+". Ending balance "+currency(last.left)+". "+Math.round(h.run.successRate*h.run.paths)+" of "+h.run.paths+" overlapping periods met all goals. These are historical counts.");
  function annual(title:string,headers:string[],cells:(year:number)=>string[]){
    for(let i=0;i<=years;i++){
      if(i===0||y<70){
        newPage(title);
        line(dollars+"    /    "+years+" years    /    "+v.rate+"% before fees    /    "+scenario);
        y-=6;
        tableRow(headers,true);
      }
      tableRow([String(i),...cells(i)]);
    }
  }
  annual("Annual balances",["Year","P10","Median","P90","Funded","Steady"],i=>[currency(band.p10[i]),currency(band.p50[i]),currency(band.p90[i]),formatTargetRate(odds[i]),currency(rows[i].balance[basis])]);
  if(a)annual("Steady account balances",["Year",...names,"Draws","Taxes"],i=>{
    const row=rows[i];
    const scale=basis==="real"&&row.balance.nominal?row.balance.real/row.balance.nominal:1;
    return [...names.map((_,k)=>currency((row.accounts?.end[k]??0)*scale)),currency(row.withdrawn[basis]),currency(row.tax[basis])];
  });
  return doc.save();
}
