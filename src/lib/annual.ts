import type {BalanceBand} from "./simulation";
import {scenarios} from "./projection";
import type {PlanSettings} from "./storage";
export function annualLabel({values,scenario,basis,extras,model}:PlanSettings,steady:boolean){
  const stress=scenario==="steady"?"No stress test":scenarios.find(s=>s.key===scenario)?.label;
  return [steady?"Steady":"Simulated ("+model+")",values.rate+"% annual return before "+extras.fee+"% fees",stress,basis==="real"?"Today’s dollars":"Future dollars"].join(" · ");
}
export function annualCsv(label:string,band:BalanceBand,odds:number[],age:number|null,steadyCsv?:string){
  const rows=steadyCsv??[
    ["Year",...(age===null?[]:["End age"]),"P10","Median","P90","Spending funded (%)"].join(","),
    ...band.p50.map((v,i)=>[i,...(age===null?[]:[age+i]),Math.round(band.p10[i]),Math.round(v),Math.round(band.p90[i]),(odds[i]*100).toFixed(2)].join(","))
  ].join("\n");
  return rows.trimEnd().split(/\r?\n/).map((line,i)=>line+','+(i===0?"Assumptions":'"'+label.replaceAll('"','""')+'"')).join("\r\n");
}
