import {resizeAccounts} from "./accounts";
import {MAX_INCOMES,monthlyInput,targetOf} from "./extras";
import {inputConfig} from "./projection";
import {drawNormals,hasPathFormula,runSimulation,searchSpendForSuccess,simulateMarkets,spendForSuccess,sustainableSpends,type NormalDraws} from "./simulation";
import type {PlanSettings} from "./storage";

export interface Limits{
  minimum:number;
  extra:number;
  years:number;
  wage:number;
  source:number;
  cuts:number;
}
interface Proposal{
  plan:PlanSettings;
  rate:number;
  funding:number;
  years:number;
  extra:number;
  cuts:number;
  income:number;
}
export interface SearchResult{
  choices:Proposal[];
  closest?:Proposal;
}
export function optimize(base:PlanSettings,limits:Limits,progress=(n:number)=>{void n},draws:NormalDraws=drawNormals(base.seed)):SearchResult{
  const {minimum,extra,years,wage,source,cuts}=limits;
  const {portfolio,spend,years:horizon}=base.values;
  const {incomes,accounts}=base.extras;
  const item=incomes[source];
  const target=targetOf(base.extras);
  if(!Object.values(limits).every(Number.isSafeInteger)||minimum<inputConfig("spend").min||minimum>spend||
    extra<0||extra+portfolio>inputConfig("portfolio").max||years<0||years>20||cuts<0||cuts>50||cuts%5||
    source< -1||wage<0||wage>monthlyInput.max||
    (source!==-1&&(!item||item.wage!=="extend"||!item.to||item.to>=horizon))||
    (years&&source===-1&&(!wage||incomes.length>=MAX_INCOMES))) throw Error("Invalid search limits");
  const work=Math.max(0,Math.min(years,horizon-1-(item?.to??0),base.ages?75-base.ages.you-(item?.to??0):20));
  const midpoint=Math.floor(extra/2);
  const profiles=[
    [0,0],[work,0],[0,extra],[work,extra],[Math.ceil(work/2),midpoint],[work,midpoint],[Math.ceil(work/2),extra]
  ];
  const grid=new Map<string,number[]>();
  for(const [duration,savings] of profiles)for(const cut of [0,cuts]){
    const key=[duration,savings,cut];
    grid.set(key.join(),key);
  }
  const options:Proposal[]=[];
  let closest:Proposal|undefined;
  let checked=0;
  for(const [duration,savings,cut] of grid.values()){
    const total=portfolio+savings;
    const revised=duration===0?incomes:item?incomes.map((i,k)=>k===source?{...i,to:item.to!+duration}:i)
      :[...incomes,{name:"New wages",monthly:wage,from:1,to:duration,rises:true,wage:"extend" as const}];
    const extras={...base.extras,incomes:revised,accounts:accounts&&resizeAccounts(accounts,total)};
    const markets=simulateMarkets(draws,base.values,base.scenario,extras,horizon,base.model);
    const guardrails=cut?{maxCut:cut}:null;
    const evaluate=(amount:number)=>{
      const run=runSimulation(markets,total,amount,{guardrails});
      const plan={...base,values:{...base.values,portfolio:total,spend:amount},extras,flexible:!!cut,maxCut:cut||base.maxCut};
      return {plan,rate:run.successRate,funding:run.fundingRate??run.successRate,years:duration,extra:savings,cuts:cut,income:duration?(item?.monthly??wage):0};
    };
    let result=evaluate(spend);
    if(result.rate<target&&minimum<spend){
      const boundary=!guardrails&&hasPathFormula(markets)?spendForSuccess(sustainableSpends(markets,total).sort(),target)
        :searchSpendForSuccess(markets,total,target,guardrails,spend);
      const budget=Math.min(spend,Math.max(minimum,boundary));
      const candidates=cut?[budget+5,budget+2,budget+1,budget,budget-1,budget-2,minimum]:[budget,budget-1,minimum];
      for(const amount of new Set(candidates)){
        if(amount<minimum||amount>=spend)continue;
        const candidate=evaluate(amount);
        if(candidate.rate>result.rate)result=candidate;
        if(candidate.rate>=target){result=candidate;break}
      }
    }
    if(result.rate>=target){
      if(duration||savings||result.plan.values.spend!==spend||cut!==(base.flexible?base.maxCut:0))options.push(result);
    }else if(!closest||result.rate>closest.rate)closest=result;
    progress(Math.round(++checked/grid.size*100));
  }
  // Keep distinct, non-dominated options and favor different compromises.
  const front=options.filter(a=>!options.some(b=>b!==a&&b.years<=a.years&&b.extra<=a.extra&&b.cuts<=a.cuts&&b.plan.values.spend>=a.plan.values.spend));
  const choices:Proposal[]=[];
  for(const field of ["spend","years","extra","cuts"] as const){
    const score=(a:Proposal)=>(field==="spend"?-a.plan.values.spend:a[field]);
    const next=front.filter(o=>!choices.includes(o)).sort((a,b)=>score(a)-score(b)||b.plan.values.spend-a.plan.values.spend||a.cuts-b.cuts||a.years-b.years)[0];
    if(next)choices.push(next);
    if(choices.length===3)break;
  }
  return {choices,closest};
}
