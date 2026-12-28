import {HISTORY_START,HISTORY_END,YEARS} from "./history";
import {feeKeeps} from "./extras";
import {drawNormals,simulateMarkets,runSimulation,percentile,type SimulationRun,type SimulatedMarkets} from "./simulation";
import type {PlanSettings} from "./storage";
import type {Basis} from "./projection";

export function windows(years:number){
  if(!Number.isInteger(years)||years<1||years>YEARS.length) throw new RangeError("Incomplete historical interval");
  return Array.from({length:HISTORY_END-HISTORY_START+2-years},(_,i)=>HISTORY_START+i);
}

export function replay(plan:PlanSettings, stocks:number){
  if(!Number.isFinite(stocks)||stocks<0||stocks>100) throw new RangeError("Invalid allocation");
  const {values,extras,flexible,maxCut}=plan;
  const {portfolio,spend,years}=values;
  const starts=windows(years);
  // Keep planned prices for forward-looking cash flow estimates. Only realized
  // prices and returns come from the historical record, without stress overrides.
  const markets=simulateMarkets(drawNormals(1,starts.length,years),values,"steady",extras,years,"steady");
  const drift=markets.drift=new Float64Array(starts.length*(years+1));
  starts.forEach((_,p)=>{
    let level=1;
    const start=p*(years+1);
    drift[start]=1;
    for(let i=0;i<years;i++){
      const [s,b,cpi]=YEARS[p+i];
      const rate=b+(s-b)*stocks/100;
      markets.growth[p*years+i]=((1+rate/100)*feeKeeps(extras.fee))**(1/12);
      level*=1+cpi/100;
      drift[start+i+1]=level/markets.priceLevel[(i+1)*12];
    }
  });
  const run=runSimulation(markets,portfolio,spend,{recordBalances:true,guardrails:flexible?{maxCut}:null});
  return {starts,run,markets};
}
export function trace(run:SimulationRun,markets:SimulatedMarkets,p:number,basis:Basis){
  if(!Number.isInteger(p)||p<0||p>=run.paths||!run.balances)throw new RangeError("Missing path");
  const start=p*(run.years+1);
  const price=(y:number)=>run.priceLevel[y*12]*(run.drift?.[start+y]??1);
  const balances=run.balances;
  return Array.from({length:run.horizon},(_,i)=>({
    year:i+1,net:(markets.growth[p*run.years+i]**12-1)*100,
    inflation:(price(i+1)/price(i)-1)*100,
    left:balances[start+i+1]/(basis==="real"?price(i+1):1)
  }));
}

export function shortfalls(run:SimulationRun){
  const months=run.horizon*12;
  const failed=Array.from(run.fundedMonths, (m,p)=>({m,p})).filter(({m})=>m<months).sort((a,b)=>a.m-b.m);
  const bins=new Map<number,number>();
  for(const {m} of failed){
    const year=Math.floor(m/12)+1;
    bins.set(year,(bins.get(year)??0)+1);
  }
  const count=failed.length;
  return {count,bins,median:count?percentile(failed.map(f=>f.m),0.5):null,
    sample:failed[Math.floor(count/2)]?.p,earliest:failed[0],
    reserveOnly:run.paths-count-Math.round(run.successRate*run.paths)};
}
